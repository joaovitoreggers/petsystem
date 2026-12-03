import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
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

/** Corpo de criação de uma PET já com as assinaturas de abertura. */
export async function signedOpening<T extends object>(
  dataSource: DataSource,
  companyGroupId: string,
  body: T,
): Promise<T & { draftId: string }> {
  const draftId = randomUUID();
  const contentSnapshot = buildOpeningSnapshot(body as unknown as CreateWorkPermitDto);
  for (const petRole of ['emitente', 'executante'] as const) {
    await sign(dataSource, companyGroupId, { draftId, petRole, lifecycleEvent: 'abertura', contentSnapshot });
  }
  return { ...body, draftId };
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
