import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { assertOwnedByScope, filterOwnedByScope, TenantScope, restrictedBranchId } from '../auth/tenant-scope';
import { CompaniesService } from '../companies/companies.service';
import { WorkTeamsService } from '../companies/work-teams.service';
import { BranchesService } from '../tenancy/branches.service';
import { PinSetMethod, TeamMember } from './entities/team-member.entity';
import { CreateTeamMemberData, type ITeamMemberRepository, TEAM_MEMBER_REPOSITORY, UpdateTeamMemberData } from './repositories/team-member-repository.interface';

export type CreateTeamMemberInput = Omit<CreateTeamMemberData, 'company'> & { company?: string };
export type UpdateTeamMemberInput = UpdateTeamMemberData;

export interface PinAudit {
  userId: string;
  method: PinSetMethod;
  reason?: string;
}

const NOT_FOUND_MESSAGE = 'Funcionário não encontrado';
const PIN_SALT_ROUNDS = 10;

/**
 * Público boundary de TeamMembersModule — controllers só dependem deste
 * service.
 */
@Injectable()
export class TeamMembersService {
  constructor(
    @Inject(TEAM_MEMBER_REPOSITORY)
    private readonly teamMemberRepository: ITeamMemberRepository,
    private readonly branchesService: BranchesService,
    private readonly companiesService: CompaniesService,
    private readonly workTeamsService: WorkTeamsService,
  ) {}

  async findAll(scope?: TenantScope): Promise<TeamMember[]> {
    const members = await this.teamMemberRepository.findAll(scope);
    return filterOwnedByScope(members, scope);
  }

  // Dentro do grupo do usuário; platform-admin (sem grupo) procura em todos.
  findByRegistration(registration: string, scope?: TenantScope): Promise<TeamMember | null> {
    return this.teamMemberRepository.findByRegistration(registration, groupFilter(scope));
  }

  async create(data: CreateTeamMemberInput, scope?: TenantScope): Promise<TeamMember> {
    const companyGroupId = data.companyGroupId ?? scope?.companyGroupId ?? null;
    if (!companyGroupId) {
      throw new BadRequestException(
        'Não foi possível determinar o grupo de empresas deste cadastro',
      );
    }
    // A matrícula só precisa ser única dentro do grupo.
    const existing = await this.teamMemberRepository.findByRegistration(data.registration, companyGroupId);
    if (existing) {
      throw new ConflictException('Já existe um funcionário cadastrado com essa matrícula');
    }
    const branchId =
      restrictedBranchId(scope) ??
      (data.branchId !== undefined ? data.branchId : await this.resolveBranchId(companyGroupId, data.unit));
    const affiliation = await this.resolveAffiliation(companyGroupId, data);
    try {
      return await this.teamMemberRepository.create({
        ...data,
        ...affiliation,
        company: affiliation.company ?? data.company ?? '',
        isThirdParty: affiliation.isThirdParty ?? data.isThirdParty,
        companyGroupId,
        branchId,
      });
    } catch (err) {
      // 23505 = unique_violation: outro cadastro com a mesma matrícula passou
      // entre a checagem acima e o insert.
      const e = err as { code?: string; driverError?: { code?: string } };
      if (e?.code === '23505' || e?.driverError?.code === '23505') {
        throw new ConflictException('Já existe um funcionário cadastrado com essa matrícula');
      }
      throw err;
    }
  }

  async update(registration: string, data: UpdateTeamMemberInput, scope?: TenantScope): Promise<TeamMember> {
    const current = await this.teamMemberRepository.findByRegistration(registration, groupFilter(scope));
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);

    const branchId =
      data.unit !== undefined
        ? (restrictedBranchId(scope) ?? (await this.resolveBranchId(current.companyGroupId, data.unit)))
        : undefined;
    const affiliation =
      data.companyId !== undefined || data.teamId !== undefined
        ? await this.resolveAffiliation(current.companyGroupId, data, current)
        : {};
    const updated = await this.teamMemberRepository.update(current.id, {
      ...data,
      ...affiliation,
      ...(branchId !== undefined ? { branchId } : {}),
    });
    if (!updated) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return updated;
  }

  // Só grava o PIN (sem tocar no resto do cadastro). Quem pode fazer isso, e
  // com qual prova, é decidido em TeamMemberPinService.
  async setPin(registration: string, pin: string, audit: PinAudit, scope?: TenantScope): Promise<void> {
    const current = await this.teamMemberRepository.findByRegistration(registration, groupFilter(scope));
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);

    const pinHash = await bcrypt.hash(pin, PIN_SALT_ROUNDS);
    await this.teamMemberRepository.update(current.id, {
      pinHash,
      pinSetAt: new Date(),
      pinSetBy: audit.userId,
      pinSetMethod: audit.method,
      pinSetReason: audit.reason ?? null,
    });
  }

  async delete(registration: string, scope?: TenantScope): Promise<void> {
    const current = await this.teamMemberRepository.findByRegistration(registration, groupFilter(scope));
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);

    await this.teamMemberRepository.delete(current.id);
  }

  // Só para a migração do seed: preenche grupo/filial em funcionários que já
  // existiam antes da multi-tenancy, sem mexer em mais nada do cadastro.
  async backfillTenancy(
    id: string,
    data: { companyGroupId: string | null; branchId: string | null },
  ): Promise<void> {
    await this.teamMemberRepository.update(id, data);
  }

  // Vínculo empresa/equipe: ambos têm de ser do mesmo grupo do funcionário e a
  // equipe, da empresa escolhida. Com empresa cadastrada, o nome e o "terceiro"
  // do funcionário vêm dela (o cadastro manda, não o texto livre).
  private async resolveAffiliation(
    companyGroupId: string | null,
    data: { companyId?: string | null; teamId?: string | null; company?: string },
    current?: TeamMember,
  ): Promise<{ companyId?: string | null; teamId?: string | null; company?: string; isThirdParty?: boolean }> {
    const companyId = data.companyId !== undefined ? data.companyId : (current?.companyId ?? null);
    if (!companyId) {
      if (data.teamId) {
        throw new BadRequestException('Escolha a empresa antes da equipe');
      }
      if (!current && !data.company) {
        throw new BadRequestException('Informe a empresa do funcionário');
      }
      return {};
    }
    const company = await this.companiesService.findById(companyId);
    if (!company || !companyGroupId || company.companyGroupId !== companyGroupId) {
      throw new BadRequestException('Empresa não encontrada');
    }
    // Trocar de empresa sem escolher equipe solta a equipe antiga (era de outra empresa).
    const teamId =
      data.teamId !== undefined
        ? data.teamId
        : current && current.companyId !== company.id
          ? null
          : (current?.teamId ?? null);
    if (teamId) {
      const team = await this.workTeamsService.findById(teamId);
      if (!team || team.companyId !== company.id) {
        throw new BadRequestException('Equipe não encontrada nessa empresa');
      }
    }
    return { companyId: company.id, teamId, company: company.name, isThirdParty: company.isThirdParty };
  }

  // Tenta casar o texto livre `unit` com uma filial cadastrada no grupo
  // dono do registro — sem front-end de seleção de filial nesta fase, é a
  // melhor aproximação disponível. Sem match, fica sem filial mesmo (ainda
  // assim pertence ao grupo).
  private async resolveBranchId(companyGroupId: string | null, unit: string): Promise<string | null> {
    if (!companyGroupId) {
      return null;
    }
    const branch = await this.branchesService.findByCompanyGroupAndName(companyGroupId, unit);
    return branch?.id ?? null;
  }
}

// Grupo a que a busca por matrícula fica restrita: o do usuário. Quem não tem
// grupo (platform-admin, seed) procura em todos.
function groupFilter(scope?: TenantScope): string | null | undefined {
  if (!scope || scope.role === 'platform-admin') {
    return undefined;
  }
  return scope.companyGroupId;
}
