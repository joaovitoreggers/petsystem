import { createHash, randomBytes } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { assertOwnedByScope, filterOwnedByScope, TenantScope, restrictedBranchId } from '../auth/tenant-scope';
import { WorkPermitSignaturesService } from '../work-permit-signatures/work-permit-signatures.service';
import { WorkPermitSignature } from '../work-permit-signatures/entities/work-permit-signature.entity';
import { findOpenAlerts } from '../evacuation/open-alerts';
import {
  EVACUATION_ALERT_REPOSITORY,
  type IEvacuationAlertRepository,
} from '../evacuation/repositories/evacuation-alert-repository.interface';
import { BranchesService } from '../tenancy/branches.service';
import { ChecklistItemsService } from '../checklist-items/checklist-items.service';
import { TeamMembersService } from '../team-members/team-members.service';
import { UsersService } from '../users/users.service';
import { hazardProblem } from './hazards';
import { buildClosingSnapshot } from './closing-snapshot';
import { CloseWorkPermitDto } from './dto/close-work-permit.dto';
import { CreateWorkPermitDto } from './dto/create-work-permit.dto';
import {
  checklistProblem,
  computeValidUntil,
  documentProblems,
  isExpired,
  isPastDate,
  needsO2Cause,
  requiresGas,
  SUPERVISOR_DOCUMENT,
  teamCompositionProblem,
  unknownAreas,
} from './emission-rules';
import { DRAFT_ID_CONSTRAINT, WorkPermit, WorkPermitGasReading } from './entities/work-permit.entity';
import { findGasViolations } from './gas-limits';
import { buildOpeningSnapshot } from './opening-snapshot';
import { detectImageMime, MAX_SITE_PHOTO_BYTES, sanitizeSitePhoto } from './site-photo';
import { type IWorkPermitRepository, WORK_PERMIT_REPOSITORY } from './repositories/work-permit-repository.interface';

// `companyGroupId`/`branchId` não fazem parte do DTO (o controller nunca os
// recebe do cliente, resolve a partir da sessão) — só o seed os informa
// explicitamente, pra migrar registros antigos direto pro grupo certo.
export type CreateWorkPermitInput = CreateWorkPermitDto & {
  companyGroupId?: string | null;
  branchId?: string | null;
};

export type CloseWorkPermitInput = CloseWorkPermitDto;

export interface AddReadingInput {
  gas: WorkPermitGasReading;
  o2Cause?: string;
}

/** Se quem está logado pode liberar uma entrada em espaço confinado. */
export interface EmitterStatus {
  supervisor: boolean;
  validUntil: string | null;
  problem: string | null;
}

/** O que o vigia vê pelo link: o necessário para acompanhar, sem cadastro nem foto. */
export interface WatchView {
  id: string;
  location: string;
  unit: string;
  areas: string[];
  status: string;
  validUntil: string | null;
  technician: string;
  alarm: boolean;
  readings: { time: string; text: string }[];
  team: { name: string; petRole: string }[];
  hazards: { id: string; hazard: string; control: string }[];
}

/** Alarmes em aberto que quem encerra a PET precisa ver antes. */
export interface OpenAlarm {
  since: string | null;
  generalSince: string | null;
}

const OPEN_ALARM_MESSAGE =
  'Há um alarme de evacuação em aberto. Confira se todos saíram e confirme para encerrar a PET';

const NOT_FOUND_MESSAGE = 'PET não encontrada';
const ALREADY_CLOSED_MESSAGE = 'A PET já foi encerrada';

/**
 * Público boundary de WorkPermitsModule — controllers e outros módulos só
 * dependem deste service.
 */
@Injectable()
export class WorkPermitsService {
  constructor(
    @Inject(WORK_PERMIT_REPOSITORY)
    private readonly workPermitRepository: IWorkPermitRepository,
    private readonly branchesService: BranchesService,
    private readonly workPermitSignaturesService: WorkPermitSignaturesService,
    private readonly teamMembersService: TeamMembersService,
    private readonly checklistItemsService: ChecklistItemsService,
    private readonly usersService: UsersService,
    @Inject(EVACUATION_ALERT_REPOSITORY)
    private readonly evacuationAlertRepository: IEvacuationAlertRepository,
  ) {}

  async findAll(scope?: TenantScope): Promise<WorkPermit[]> {
    const permits = await this.workPermitRepository.findAll(scope);
    return filterOwnedByScope(permits, scope);
  }

  async findById(id: string, scope?: TenantScope): Promise<WorkPermit | null> {
    const permit = await this.workPermitRepository.findById(id);
    if (!permit) {
      return null;
    }
    assertOwnedByScope(permit, scope, NOT_FOUND_MESSAGE);
    return permit;
  }

  async create(data: CreateWorkPermitInput, scope?: TenantScope): Promise<WorkPermit> {
    const companyGroupId = data.companyGroupId ?? scope?.companyGroupId ?? null;
    if (!companyGroupId) {
      throw new BadRequestException(
        'Não foi possível determinar o grupo de empresas desta PET',
      );
    }
    const branchId =
      restrictedBranchId(scope) ??
      (data.branchId !== undefined ? data.branchId : await this.resolveBranchId(companyGroupId, data.unit));

    // Sem draftId: caminho legado (seed, criações fora do assistente novo)
    // — usa `technician` do corpo diretamente, sem exigir assinatura.
    if (!data.draftId) {
      const permit = await this.workPermitRepository.create({
        ...data,
        technician: data.technician ?? '',
        companyGroupId,
        branchId,
      });
      return permit;
    }

    // A atmosfera é conferida aqui também, não só no assistente (defesa em
    // profundidade, mesmo raciocínio de gas-limits.ts): uma PET assinada com
    // leitura fora do limite nunca deveria ser emitida, e o alarme não vem
    // do cliente.
    const openingReading = data.gas ? openingReadingFor(data) : null;
    if (openingReading && openingReading.violations.length > 0) {
      throw new BadRequestException(
        `Emissão bloqueada: atmosfera fora do limite de segurança (${openingReading.violations
          .map((v) => v.message)
          .join(' ')})`,
      );
    }

    const validUntil = await this.assertEmissionRules(data, companyGroupId, scope);

    // Com draftId: exige assinatura real do emitente e do executante para
    // este mesmo conteúdo — `technician` nunca vem do corpo aqui, sempre do
    // nome capturado na assinatura (ver WorkPermitSignaturesService).
    const snapshot = buildOpeningSnapshot(data);
    const signatures = await this.workPermitSignaturesService.requireDraftSignatures(
      data.draftId,
      snapshot,
      // NR-33 33.5.6 h: em espaço confinado o vigia também assina.
      data.areas.includes('confinado') ? ['emitente', 'executante', 'vigia'] : ['emitente', 'executante'],
      scope,
    );
    const emitente = signatures.find((s) => s.petRole === 'emitente')!;
    const executante = signatures.find((s) => s.petRole === 'executante')!;
    const executes = data.team?.some(
      (m) => m.petRole === 'equipe' && m.registration === executante.signerTeamMemberRegistration,
    );
    if (!executes) {
      throw new BadRequestException('Quem assina como executante precisa estar entre os executantes da PET');
    }
    if (data.areas.includes('confinado')) {
      const watches = signatures.some(
        (s) =>
          s.petRole === 'vigia' &&
          data.team?.some((m) => m.petRole === 'vigia' && m.registration === s.signerTeamMemberRegistration),
      );
      if (!watches) {
        throw new BadRequestException('Quem assina como vigia precisa ser um vigia desta PET');
      }
      const status = await this.supervisorStatus(emitente.signerUserId, companyGroupId);
      if (status.problem) {
        throw new BadRequestException(status.problem);
      }
    }

    // PET e vínculo das assinaturas valem juntos ou não valem. O `draftId`
    // único no banco decide entre requisições simultâneas, que passam juntas
    // pela conferência acima.
    const draftId = data.draftId;
    try {
      return await this.workPermitRepository.create(
        {
          ...data,
          technician: emitente.signerName,
          companyGroupId,
          branchId,
          alarm: false,
          validUntil,
          // A leitura da abertura entra no histórico de medições da PET, como as
          // seguintes (addReading) — antes a PET nascia sem nenhuma leitura.
          ...(openingReading ? { readings: [openingReading.entry] } : {}),
        },
        (permit, manager) =>
          this.workPermitSignaturesService.linkDraftToWorkPermit(draftId, permit.id, companyGroupId, manager),
      );
    } catch (err) {
      if (isDraftAlreadyUsed(err)) {
        throw new ConflictException('Estas assinaturas já foram usadas em outra PET');
      }
      throw err;
    }
  }

  // As mesmas travas do assistente, conferidas contra o cadastro: o que vem no
  // corpo da requisição não prova que alguém pode entrar. Devolve a validade.
  private async assertEmissionRules(
    data: CreateWorkPermitInput,
    companyGroupId: string,
    scope?: TenantScope,
  ): Promise<Date> {
    if (unknownAreas(data.areas).length > 0) {
      throw new BadRequestException('Área de risco desconhecida');
    }
    if (requiresGas(data.areas) && !data.gas) {
      throw new BadRequestException('Informe a medição atmosférica antes de emitir esta PET');
    }
    const team = data.team ?? [];
    const composition = teamCompositionProblem(data.areas, team);
    if (composition) {
      throw new BadRequestException(composition);
    }

    const memberScope: TenantScope = { role: 'admin', companyGroupId, branchId: null };
    const blocked: string[] = [];
    for (const registration of new Set(team.map((m) => m.registration))) {
      const member = await this.teamMembersService.findByRegistration(registration, memberScope);
      if (!member || member.companyGroupId !== companyGroupId) {
        throw new BadRequestException(`Matrícula ${registration} não encontrada no cadastro de funcionários`);
      }
      const problems = documentProblems(member.documents, data.areas);
      if (problems.length > 0) {
        blocked.push(`${member.name}: ${problems.join(', ')}`);
      }
    }
    if (blocked.length > 0) {
      throw new BadRequestException(`Entrada bloqueada. ${blocked.join('; ')}`);
    }

    const customItems = (await this.checklistItemsService.findAll(scope)).filter(
      (item) => item.companyGroupId === companyGroupId && data.areas.includes(item.riskAreaId),
    );
    const hazards = hazardProblem(data.areas, data.hazards);
    if (hazards) {
      throw new BadRequestException(hazards);
    }
    if (data.gas && requiresGas(data.areas) && needsO2Cause(data.gas.o2) && !data.o2Cause?.trim()) {
      throw new BadRequestException('Oxigênio diferente de 20,9%: informe a causa conhecida e controlada (NR-33)');
    }

    const checklist = checklistProblem(
      data.areas,
      customItems.map((item) => item.id),
      data.checklist,
    );
    if (checklist) {
      throw new BadRequestException(checklist);
    }

    const validUntil = computeValidUntil(data.plannedEnd);
    if (!validUntil) {
      throw new BadRequestException('O término previsto precisa ser um horário nas próximas 12 horas');
    }
    return validUntil;
  }

  async close(id: string, data: CloseWorkPermitInput, scope?: TenantScope): Promise<WorkPermit> {
    const current = await this.workPermitRepository.findById(id);
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);
    // Um registro encerrado é o que foi assinado: não se encerra de novo.
    if (current.status === 'fechada') {
      throw new ConflictException(ALREADY_CLOSED_MESSAGE);
    }
    // Conferido aqui, e não só na tela: o alarme pode ter sido acionado depois
    // que o diálogo de encerramento foi aberto. Encerrar não encerra o alarme.
    if (data.alarmAcknowledged !== true) {
      const alarm = await this.alarmOf(current);
      if (alarm.since || alarm.generalSince) {
        throw new ConflictException(OPEN_ALARM_MESSAGE);
      }
    }

    // Sem signatureIds: caminho legado — usa `closedBy` do corpo
    // diretamente, sem exigir assinatura (mesmo raciocínio de create()).
    if (!data.signatureIds || data.signatureIds.length === 0) {
      return this.closeOpenPermit(id, data);
    }

    const snapshot = buildClosingSnapshot(id, data);
    const signatures = await this.workPermitSignaturesService.requireClosingSignatures(
      id,
      data.signatureIds,
      snapshot,
      scope,
    );
    return this.closeOpenPermit(id, { ...data, closedBy: signerNameFor(signatures) });
  }

  async openAlarm(id: string, scope?: TenantScope): Promise<OpenAlarm> {
    const current = await this.workPermitRepository.findById(id);
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);
    return this.alarmOf(current);
  }

  private async alarmOf(permit: WorkPermit): Promise<OpenAlarm> {
    const { own, general } = await findOpenAlerts(this.evacuationAlertRepository, permit);
    return {
      since: own?.triggeredAt.toISOString() ?? null,
      generalSince: general?.triggeredAt.toISOString() ?? null,
    };
  }

  // O repositório só encerra o que ainda não está encerrado; sem linha
  // afetada, ou a PET sumiu ou outra requisição a encerrou antes.
  private async closeOpenPermit(id: string, data: CloseWorkPermitInput & { closedBy?: string }): Promise<WorkPermit> {
    const closed = await this.workPermitRepository.close(id, data);
    if (closed) {
      return closed;
    }
    if (await this.workPermitRepository.findById(id)) {
      throw new ConflictException(ALREADY_CLOSED_MESSAGE);
    }
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  async addReading(id: string, data: AddReadingInput, scope?: TenantScope): Promise<WorkPermit> {
    const current = await this.workPermitRepository.findById(id);
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);
    if (current.status === 'fechada') {
      throw new ConflictException('A PET já foi encerrada: não aceita novas medições');
    }
    if (isExpired(current)) {
      throw new ConflictException('A PET venceu: encerre-a e emita uma nova');
    }

    // Com algum gás fora do limite a medição entra de qualquer jeito (é o
    // alarme); a causa só é cobrada de uma leitura que seria aceita como boa.
    const accepted = findGasViolations(data.gas, '').length === 0;
    if (accepted && requiresGas(current.areas) && needsO2Cause(data.gas.o2) && !data.o2Cause?.trim()) {
      throw new BadRequestException('Oxigênio diferente de 20,9%: informe a causa conhecida e controlada (NR-33)');
    }

    const updated = await this.workPermitRepository.addReading(id, data);
    if (!updated) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return updated;
  }

  async emitterStatus(userId: string, scope: TenantScope): Promise<EmitterStatus> {
    return this.supervisorStatus(userId, scope.companyGroupId);
  }

  // NR-33 33.3.3: quem libera a entrada é o supervisor, com capacitação em dia.
  // A prova é o documento no cadastro de funcionário ligado ao usuário.
  private async supervisorStatus(userId: string | null, companyGroupId: string | null): Promise<EmitterStatus> {
    const refuse = (problem: string): EmitterStatus => ({ supervisor: false, validUntil: null, problem });
    const user = userId ? await this.usersService.findById(userId) : null;
    if (!user?.teamMemberRegistration || !companyGroupId) {
      return refuse(
        `Para liberar espaço confinado, ligue o usuário ao cadastro de funcionário com "${SUPERVISOR_DOCUMENT}"`,
      );
    }
    const member = await this.teamMembersService.findByRegistration(user.teamMemberRegistration, {
      role: 'admin',
      companyGroupId,
      branchId: null,
    });
    if (!member || member.companyGroupId !== companyGroupId) {
      return refuse('O cadastro de funcionário ligado ao usuário não foi encontrado');
    }
    const date = member.documents?.[SUPERVISOR_DOCUMENT];
    if (!date || isPastDate(date)) {
      return refuse(`${member.name}: "${SUPERVISOR_DOCUMENT}" ${date ? 'vencido' : 'não cadastrado'}`);
    }
    return { supervisor: true, validUntil: String(date).slice(0, 10), problem: null };
  }

  /**
   * Gera o link do vigia (NR-33 33.5.7.2). Cada geração troca o segredo, então
   * o link anterior deixa de valer.
   */
  async createWatchToken(id: string, scope?: TenantScope): Promise<{ token: string; validUntil: string | null }> {
    const current = await this.workPermitRepository.findById(id);
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);
    if (current.status === 'fechada' || isExpired(current)) {
      throw new ConflictException('A PET não está em vigor: não há o que o vigia acompanhar');
    }
    const token = randomBytes(32).toString('base64url');
    await this.workPermitRepository.setWatchTokenHash(id, hashToken(token));
    return { token, validUntil: current.validUntil?.toISOString() ?? null };
  }

  // Sem sessão: o segredo do link é a autorização. Vale enquanto a PET vale.
  async findByWatchToken(token: string): Promise<WorkPermit | null> {
    const permit = await this.workPermitRepository.findByWatchTokenHash(hashToken(token));
    return !permit || permit.status === 'fechada' || isExpired(permit) ? null : permit;
  }

  async watchView(token: string): Promise<WatchView | null> {
    const permit = await this.findByWatchToken(token);
    if (!permit) {
      return null;
    }
    return {
      id: permit.id,
      location: permit.location,
      unit: permit.unit,
      areas: permit.areas,
      status: permit.status,
      validUntil: permit.validUntil?.toISOString() ?? null,
      technician: permit.technician,
      alarm: permit.alarm,
      readings: (permit.readings ?? []).slice(-10),
      team: (permit.team ?? []).map((m) => ({ name: m.name, petRole: m.petRole })),
      hazards: permit.hazards ?? [],
    };
  }

  /**
   * Anexa (ou troca) a foto do ponto de entrada. O tipo é conferido pelo
   * conteúdo do arquivo, a imagem é regravada sem metadados (ver
   * sanitizeSitePhoto) e uma PET já encerrada não aceita mudança — o
   * registro encerrado é o que foi assinado.
   */
  async setPhoto(id: string, data: Buffer, scope?: TenantScope): Promise<WorkPermit> {
    const current = await this.workPermitRepository.findById(id);
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);
    if (current.status === 'fechada') {
      throw new ConflictException('A PET já foi encerrada: não é possível alterar a foto');
    }
    if (data.length === 0) {
      throw new BadRequestException('Envie a imagem no corpo da requisição');
    }
    if (data.length > MAX_SITE_PHOTO_BYTES) {
      throw new PayloadTooLargeException('A foto passa de 5 MB');
    }
    const mime = detectImageMime(data);
    if (!mime) {
      throw new BadRequestException('Formato de imagem não suportado — use JPEG, PNG ou WebP');
    }
    const clean = await sanitizeSitePhoto(data, mime).catch(() => {
      throw new BadRequestException('Não foi possível processar a imagem: arquivo corrompido ou grande demais');
    });
    const updated = await this.workPermitRepository.savePhoto(id, mime, clean);
    if (!updated) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return updated;
  }

  async getPhoto(id: string, scope?: TenantScope): Promise<{ mime: string; data: Buffer }> {
    const current = await this.workPermitRepository.findById(id);
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);
    const photo = await this.workPermitRepository.findPhoto(id);
    if (!photo) {
      throw new NotFoundException('Esta PET não tem foto');
    }
    return photo;
  }

  // Só para a migração do seed: preenche grupo/filial em PETs que já
  // existiam antes da multi-tenancy, sem mexer em mais nada do registro.
  async backfillTenancy(
    id: string,
    data: { companyGroupId: string | null; branchId: string | null },
  ): Promise<void> {
    await this.workPermitRepository.updateTenancy(id, data);
  }

  // Mesma lógica de resolução por nome usada em TeamMembersService — sem
  // front-end de seleção de filial nesta fase, tenta casar `unit` (texto
  // livre) com uma filial do grupo dono da PET.
  private async resolveBranchId(companyGroupId: string | null, unit: string): Promise<string | null> {
    if (!companyGroupId) {
      return null;
    }
    const branch = await this.branchesService.findByCompanyGroupAndName(companyGroupId, unit);
    return branch?.id ?? null;
  }
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// 23505 = unique_violation, no índice do rascunho.
function isDraftAlreadyUsed(err: unknown): boolean {
  const driverError = (err as { driverError?: { code?: string; constraint?: string } })?.driverError;
  return driverError?.code === '23505' && driverError.constraint === DRAFT_ID_CONSTRAINT;
}

function openingReadingFor(data: CreateWorkPermitInput) {
  const gas = data.gas as WorkPermitGasReading;
  const time = data.start;
  return {
    violations: findGasViolations(gas, time),
    entry: {
      time,
      text: `O₂ ${gas.o2.toFixed(1)}% · CO ${gas.co.toFixed(0)} ppm · H₂S ${gas.h2s.toFixed(1)} ppm · LEL ${gas.lel.toFixed(0)}%`,
    },
  };
}

// `closedBy` vem sempre do nome capturado na(s) assinatura(s) de
// encerramento — v1 espera uma só (a pessoa que está encerrando), mas
// aceita mais de uma sem quebrar caso o encerramento venha a exigir
// múltiplos signatários no futuro.
function signerNameFor(signatures: WorkPermitSignature[]): string {
  return signatures.map((s) => s.signerName).join(', ');
}

export type { WorkPermitGasReading };
