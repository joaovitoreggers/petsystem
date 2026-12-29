import { TenantScope } from '../auth/tenant-scope';
import { WorkPermit } from '../work-permits/entities/work-permit.entity';
import { EvacuationAlert } from './entities/evacuation-alert.entity';
import { type IEvacuationAlertRepository } from './repositories/evacuation-alert-repository.interface';

// O link público mostra nome do responsável e local: vale enquanto a
// emergência é recente, não para sempre.
const LINK_TTL_AFTER_RESOLVED_MS = 24 * 60 * 60 * 1000;
const LINK_TTL_UNRESOLVED_MS = 7 * 24 * 60 * 60 * 1000;

export function isLinkExpired(alert: { triggeredAt: Date; resolvedAt: Date | null }, now = Date.now()): boolean {
  return alert.resolvedAt
    ? now - alert.resolvedAt.getTime() > LINK_TTL_AFTER_RESOLVED_MS
    : now - alert.triggeredAt.getTime() > LINK_TTL_UNRESOLVED_MS;
}

// Papel sem privilégio, recortado no grupo/filial da PET.
export function permitScope(permit: WorkPermit): TenantScope {
  return { role: 'public-status', companyGroupId: permit.companyGroupId, branchId: permit.branchId };
}

export interface OpenAlerts {
  // Alarme em aberto desta PET.
  own: EvacuationAlert | undefined;
  // Retirada geral em aberto na empresa ou na filial da PET.
  general: EvacuationAlert | undefined;
}

export async function findOpenAlerts(
  repository: IEvacuationAlertRepository,
  permit: WorkPermit,
): Promise<OpenAlerts> {
  // Sem grupo não há como alguém ter acionado um alarme para a PET.
  if (!permit.companyGroupId) return { own: undefined, general: undefined };
  const [own] = await repository.findUnresolvedByWorkPermit(permit.id, permit.companyGroupId);
  const general = (await repository.findUnresolved({ ...permitScope(permit), branchId: null })).find(
    (a) =>
      !a.workPermitId &&
      a.companyGroupId === permit.companyGroupId &&
      (!a.branchId || a.branchId === permit.branchId) &&
      !isLinkExpired(a),
  );
  return { own, general };
}
