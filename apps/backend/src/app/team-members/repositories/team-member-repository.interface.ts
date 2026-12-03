import { TenantScope } from '../../auth/tenant-scope';
import { PinSetMethod, TeamMember } from '../entities/team-member.entity';

export interface CreateTeamMemberData {
  registration: string;
  name: string;
  role: string;
  company: string;
  companyId?: string | null;
  teamId?: string | null;
  unit: string;
  companyGroupId?: string | null;
  branchId?: string | null;
  isThirdParty?: boolean;
  documents: Record<string, string>;
  phone?: string | null;
}

export interface UpdateTeamMemberData {
  name?: string;
  role?: string;
  company?: string;
  companyId?: string | null;
  teamId?: string | null;
  unit?: string;
  companyGroupId?: string | null;
  branchId?: string | null;
  isThirdParty?: boolean;
  documents?: Record<string, string>;
  phone?: string | null;
  pinHash?: string | null;
  pinSetAt?: Date | null;
  pinSetBy?: string | null;
  pinSetMethod?: PinSetMethod | null;
  pinSetReason?: string | null;
}

/**
 * Repository pattern: isolates data access for TeamMember from the ORM
 * choice. Only TeamMembersModule may depend on this token; other modules
 * go through TeamMembersService.
 */
export interface ITeamMemberRepository {
  findAll(scope?: TenantScope): Promise<TeamMember[]>;
  // `companyGroupId` undefined = sem filtro de grupo (platform-admin, seed);
  // a matrícula só é única dentro de um grupo.
  findByRegistration(registration: string, companyGroupId?: string | null): Promise<TeamMember | null>;
  create(data: CreateTeamMemberData): Promise<TeamMember>;
  update(id: string, data: UpdateTeamMemberData): Promise<TeamMember | null>;
  delete(id: string): Promise<boolean>;
}

export const TEAM_MEMBER_REPOSITORY = Symbol('TEAM_MEMBER_REPOSITORY');
