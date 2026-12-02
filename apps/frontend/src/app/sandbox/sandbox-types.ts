import {
  ChecklistCustomItem,
  Company,
  CompanyLocation,
  EmergencyContact,
  Pet,
  TeamMember,
  WorkTeam,
} from '../pet/pet-mock-data';
import { WorkPermitSignature } from '../pet/services/work-permit-signatures-api.service';

export type SandboxProfile = 'platform-admin' | 'admin' | 'gestor' | 'tecnico';

export interface SandboxUser {
  id: string;
  name: string;
  email: string;
  password: string;
  role: string;
  phone: string | null;
  companyGroupId: string | null;
  branchId: string | null;
}

export interface SandboxGroup {
  id: string;
  name: string;
  createdAt: string;
}

export interface SandboxBranch {
  id: string;
  companyGroupId: string;
  name: string;
  createdAt: string;
}

export interface SandboxTeamMember extends TeamMember {
  pin: string | null;
}

export interface SandboxAlert {
  id: string;
  workPermitId: string | null;
  triggeredAt: string;
  resolvedAt: string | null;
}

export interface SandboxPendingOtp {
  otpId: string;
  code: string;
  petRole: WorkPermitSignature['petRole'];
  lifecycleEvent: WorkPermitSignature['lifecycleEvent'];
  draftId: string | null;
  workPermitId: string | null;
  signerName: string;
}

export interface SandboxData {
  version: 1;
  /** Dia (AAAA-MM-DD) em que o conjunto inicial foi gerado — datas são relativas a ele. */
  seededOn: string;
  groups: SandboxGroup[];
  branches: SandboxBranch[];
  users: SandboxUser[];
  teamMembers: SandboxTeamMember[];
  companies: Company[];
  workTeams: WorkTeam[];
  locations: (CompanyLocation & { branchId?: string | null })[];
  contacts: EmergencyContact[];
  checklistItems: ChecklistCustomItem[];
  pets: Pet[];
  signatures: WorkPermitSignature[];
  alerts: SandboxAlert[];
  pendingOtps: SandboxPendingOtp[];
  /** Fotos do local por id da PET, como data URL (sandbox antigo salvo não tem o campo). */
  photos?: Record<string, string>;
}
