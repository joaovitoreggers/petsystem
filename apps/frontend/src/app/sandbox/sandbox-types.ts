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
  /** Cadastro de funcionário desta pessoa (de onde vem a capacitação de supervisor). */
  teamMemberRegistration?: string | null;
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
  /** Vai no link público; não é o id do alerta. */
  publicToken: string;
  workPermitId: string | null;
  triggeredAt: string;
  resolvedAt: string | null;
}

export interface SandboxSignature extends WorkPermitSignature {
  /** O que foi assinado, em forma estável. As assinaturas dos dados de partida não têm. */
  content?: string;
  /** Matrícula de quem assinou como membro da escala (executante ou vigia). */
  signerRegistration?: string | null;
}

export interface SandboxPendingOtp {
  otpId: string;
  code: string;
  requestedByUserId: string;
  expiresAt: number;
  attempts: number;
  content: string;
  signerRegistration: string | null;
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
  signatures: SandboxSignature[];
  /** Erros de PIN seguidos, por matrícula: mesmo bloqueio do sistema de verdade. */
  pinFailures?: Record<string, { count: number; until: number }>;
  alerts: SandboxAlert[];
  pendingOtps: SandboxPendingOtp[];
  /** Fotos do local por id da PET, como data URL (sandbox antigo salvo não tem o campo). */
  photos?: Record<string, string>;
  /** Segredo do link do vigia por id da PET; vale só neste navegador. */
  watchTokens?: Record<string, string>;
}
