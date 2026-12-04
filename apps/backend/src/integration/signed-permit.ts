import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { TeamMember } from '../app/team-members/entities/team-member.entity';
import { User } from '../app/users/entities/user.entity';
import { HAZARD_CATALOG } from '../app/work-permits/hazards';
import { SUPERVISOR_DOCUMENT, requiredChecklistKeys, requiredDocuments, requiresGas } from '../app/work-permits/emission-rules';
import { computeContentHash } from '../app/work-permit-signatures/canonical-snapshot';
import { WorkPermitSignature } from '../app/work-permit-signatures/entities/work-permit-signature.entity';
import { buildClosingSnapshot } from '../app/work-permits/closing-snapshot';
import { CloseWorkPermitDto } from '../app/work-permits/dto/close-work-permit.dto';
import { CreateWorkPermitDto } from '../app/work-permits/dto/create-work-permit.dto';
import { buildOpeningSnapshot } from '../app/work-permits/opening-snapshot';

// Grava as assinaturas direto no banco: a cerimônia em si (PIN, SMS,
// biometria) tem testes próprios; aqui interessa só ter uma PET assinada.
async function sign(
  dataSource: DataSource,
  companyGroupId: string,
  fields: Partial<WorkPermitSignature> & Pick<WorkPermitSignature, 'petRole' | 'lifecycleEvent' | 'contentSnapshot'>,
): Promise<string> {
  const id = randomUUID();
  await dataSource.getRepository(WorkPermitSignature).insert({
    id,
    signerType: 'user',
    signerName: 'Assinante de Teste',
    method: 'sms_otp',
    contentHash: computeContentHash(fields.contentSnapshot),
    companyGroupId,
    branchId: null,
    ...fields,
  } as never);
  return id;
}

// Executante e vigia aptos para as áreas pedidas, gravados direto no banco.
async function fitTeam(dataSource: DataSource, companyGroupId: string, areas: string[]) {
  const documents = Object.fromEntries(requiredDocuments(areas).map((code) => [code, '2999-01-01']));
  const team = [];
  for (const petRole of ['equipe', 'vigia'] as const) {
    const registration = randomUUID().slice(0, 12);
    const name = `Apto ${registration}`;
    await dataSource
      .getRepository(TeamMember)
      .insert({ name, registration, role: 'Operador', company: 'Teste', unit: 'Teste', documents, companyGroupId } as never);
    team.push({ name, registration, role: 'Operador', petRole });
  }
  return team;
}

// Conta ligada a um cadastro com a capacitação de supervisor, para assinar como
// emitente em espaço confinado.
async function supervisor(dataSource: DataSource, companyGroupId: string): Promise<string> {
  const id = randomUUID();
  const registration = id.slice(0, 12);
  await dataSource.getRepository(TeamMember).insert({
    name: 'Supervisor de Teste',
    registration,
    role: 'Supervisor',
    company: 'Teste',
    unit: 'Teste',
    documents: { [SUPERVISOR_DOCUMENT]: '2999-01-01' },
    companyGroupId,
  } as never);
  await dataSource.getRepository(User).insert({
    id,
    name: 'Supervisor de Teste',
    email: `supervisor-${id}@petsystem.local`,
    password: 'sem-login',
    role: 'tecnico',
    companyGroupId,
    teamMemberRegistration: registration,
  } as never);
  return id;
}

/** Corpo de criação de uma PET válida (equipe apta, checklist, gases) e assinada. */
export async function signedOpening<T extends { areas: string[] }>(
  dataSource: DataSource,
  companyGroupId: string,
  body: T,
): Promise<T & { draftId: string }> {
  const draftId = randomUUID();
  const team = await fitTeam(dataSource, companyGroupId, body.areas);
  const full = {
    team,
    checklist: Object.fromEntries(requiredChecklistKeys(body.areas, []).map((k) => [k, 'sim'])),
    ...(requiresGas(body.areas) ? { gas: { o2: 20.9, co: 0, h2s: 0, lel: 0 } } : {}),
    hazards: body.areas.map((area) => HAZARD_CATALOG[area][0]),
    ...body,
  };
  const contentSnapshot = buildOpeningSnapshot(full as unknown as CreateWorkPermitDto);
  const confined = body.areas.includes('confinado');
  await sign(dataSource, companyGroupId, {
    draftId,
    petRole: 'emitente',
    lifecycleEvent: 'abertura',
    contentSnapshot,
    signerUserId: confined ? await supervisor(dataSource, companyGroupId) : null,
  });
  if (confined) {
    await sign(dataSource, companyGroupId, {
      draftId,
      petRole: 'vigia',
      lifecycleEvent: 'abertura',
      contentSnapshot,
      signerType: 'team_member',
      signerTeamMemberRegistration: team[1].registration,
    });
  }
  await sign(dataSource, companyGroupId, {
    draftId,
    petRole: 'executante',
    lifecycleEvent: 'abertura',
    contentSnapshot,
    signerType: 'team_member',
    signerTeamMemberRegistration: team[0].registration,
  });
  return { ...full, draftId };
}

/** Corpo de encerramento já assinado. */
export async function signedClosing(
  dataSource: DataSource,
  companyGroupId: string,
  workPermitId: string,
  body: Pick<CloseWorkPermitDto, 'end' | 'durationMinutes' | 'reason'>,
): Promise<Pick<CloseWorkPermitDto, 'end' | 'durationMinutes' | 'reason'> & { signatureIds: string[] }> {
  const id = await sign(dataSource, companyGroupId, {
    workPermitId,
    petRole: 'encerrante',
    lifecycleEvent: 'encerramento',
    contentSnapshot: buildClosingSnapshot(workPermitId, body),
  });
  return { ...body, signatureIds: [id] };
}
