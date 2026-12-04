import { EntityManager } from 'typeorm';
import { TenantScope } from '../../auth/tenant-scope';
import {
  WorkPermit,
  WorkPermitAtmosphereAlert,
  WorkPermitChecklistAnswer,
  WorkPermitCriticalAlert,
  WorkPermitFireWatchRound,
  WorkPermitGasReading,
  WorkPermitHazard,
  WorkPermitReading,
  WorkPermitStatus,
  WorkPermitTeamMember,
} from '../entities/work-permit.entity';

export interface AddReadingData {
  gas: WorkPermitGasReading;
  o2Cause?: string;
}

export interface CreateWorkPermitData {
  id?: string;
  draftId?: string | null;
  areas: string[];
  location: string;
  unit: string;
  companyGroupId?: string | null;
  branchId?: string | null;
  teamSize: number;
  date: string;
  start: string;
  end?: string;
  timeLabel?: string;
  technician: string;
  status?: WorkPermitStatus;
  coordinates?: string;
  gas?: WorkPermitGasReading;
  readings?: WorkPermitReading[];
  atmosphereAlerts?: WorkPermitAtmosphereAlert[];
  alarm?: boolean;
  durationMinutes?: number;
  criticalAlerts?: WorkPermitCriticalAlert[];
  team?: WorkPermitTeamMember[];
  companyPhone?: string;
  description?: string;
  serviceType?: string;
  executingCompany?: string;
  plannedStart?: string;
  plannedEnd?: string;
  checklist?: Record<string, WorkPermitChecklistAnswer>;
  fireWatchRounds?: WorkPermitFireWatchRound[];
  validUntil?: Date;
  hazards?: WorkPermitHazard[];
  o2Cause?: string;
}

export interface CloseWorkPermitData {
  end: string;
  durationMinutes: number;
  reason?: string;
  closedBy?: string;
}

/**
 * Passo que precisa valer junto com a inserção da PET: roda na mesma
 * transação, e uma falha aqui desfaz a PET.
 */
export type AfterInsert = (permit: WorkPermit, manager: EntityManager) => Promise<void>;

/**
 * Repository pattern: isolates data access for WorkPermit from the ORM
 * choice. Only WorkPermitsModule may depend on this token; other modules
 * go through WorkPermitsService.
 */
export interface IWorkPermitRepository {
  findAll(scope?: TenantScope): Promise<WorkPermit[]>;
  findById(id: string): Promise<WorkPermit | null>;
  create(data: CreateWorkPermitData, afterInsert?: AfterInsert): Promise<WorkPermit>;
  // `null` quando a PET não existe ou já está encerrada.
  close(id: string, data: CloseWorkPermitData): Promise<WorkPermit | null>;
  addReading(id: string, data: AddReadingData): Promise<WorkPermit | null>;
  setWatchTokenHash(id: string, hash: string): Promise<void>;
  findByWatchTokenHash(hash: string): Promise<WorkPermit | null>;
  savePhoto(id: string, mime: string, data: Buffer): Promise<WorkPermit | null>;
  findPhoto(id: string): Promise<{ mime: string; data: Buffer } | null>;
  updateTenancy(
    id: string,
    data: { companyGroupId: string | null; branchId: string | null },
  ): Promise<WorkPermit | null>;
}

export const WORK_PERMIT_REPOSITORY = Symbol('WORK_PERMIT_REPOSITORY');
