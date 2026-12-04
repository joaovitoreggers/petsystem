import { TenantScope } from '../../auth/tenant-scope';
import { User } from '../entities/user.entity';

export interface CreateUserData {
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  phone?: string | null;
  companyGroupId: string | null;
  branchId: string | null;
  teamMemberRegistration?: string | null;
}

export interface UpdateUserData {
  name?: string;
  email?: string;
  passwordHash?: string;
  role?: string;
  phone?: string | null;
  companyGroupId?: string | null;
  branchId?: string | null;
  teamMemberRegistration?: string | null;
}

/**
 * Repository pattern: isolates data access for User from the ORM choice.
 * Only UsersModule may depend on this token; other modules go through UsersService.
 */
export interface IUserRepository {
  findAll(scope?: TenantScope): Promise<User[]>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  create(data: CreateUserData): Promise<User>;
  update(id: string, data: UpdateUserData): Promise<User | null>;
  delete(id: string): Promise<boolean>;
}

export const USER_REPOSITORY = Symbol('USER_REPOSITORY');
