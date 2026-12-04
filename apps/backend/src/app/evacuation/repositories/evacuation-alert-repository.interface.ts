import { TenantScope } from '../../auth/tenant-scope';
import { EvacuationAlert } from '../entities/evacuation-alert.entity';

export interface CreateEvacuationAlertData {
  workPermitId: string | null;
  publicTokenHash: string;
  companyGroupId: string | null;
  branchId: string | null;
}

export interface IEvacuationAlertRepository {
  findById(id: string): Promise<EvacuationAlert | null>;
  findByPublicTokenHash(publicTokenHash: string): Promise<EvacuationAlert | null>;
  create(data: CreateEvacuationAlertData): Promise<EvacuationAlert>;
  markResolved(id: string): Promise<void>;
  setBrigadeNotified(id: string, notified: boolean): Promise<void>;
  // Troca o segredo do link público (para reenviar a mensagem de um alerta).
  setPublicTokenHash(id: string, publicTokenHash: string): Promise<void>;
  findUnresolved(scope: TenantScope): Promise<EvacuationAlert[]>;
  // Do mais recente para o mais antigo, independentemente de quem acionou.
  findUnresolvedByWorkPermit(workPermitId: string, companyGroupId: string): Promise<EvacuationAlert[]>;
}

export const EVACUATION_ALERT_REPOSITORY = Symbol('EVACUATION_ALERT_REPOSITORY');
