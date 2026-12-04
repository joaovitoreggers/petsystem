import { AccessResult } from './entities/access-event.entity';

export enum AttemptStatus {
  AWAITING_DETECTION = 'AWAITING_DETECTION',
  AWAITING_READS = 'AWAITING_READS',
  COMPLETE = 'COMPLETE',
  EXPIRED = 'EXPIRED',
}

/** Quem abriu a tentativa: só essa pessoa, na mesma empresa, mexe nela. */
export interface AttemptOwner {
  userId: string;
  companyGroupId: string | null;
}

export interface RecordedRead {
  qrCode: string;
  employeeId: string | null;
  result: AccessResult;
}
