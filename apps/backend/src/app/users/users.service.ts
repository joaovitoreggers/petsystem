import {
  BadRequestException,
  ConflictException,
  Inject,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { WebAuthnCredential } from '../auth/entities/webauthn-credential.entity';
import { assertOwnedByScope, filterOwnedByScope, TenantScope } from '../auth/tenant-scope';
import { Branch } from '../tenancy/entities/branch.entity';
import { User } from './entities/user.entity';
import { UserSessionCache } from './user-session-cache';
import { type IUserRepository, USER_REPOSITORY } from './repositories/user-repository.interface';

const SALT_ROUNDS = 10;
const NOT_FOUND_MESSAGE = 'Usuário não encontrado';

// Hierarquia de papéis: ninguém atribui, edita ou exclui um papel acima do
// próprio (um gestor não vira admin nem derruba um admin; só o platform-admin
// cria outro platform-admin).
const ROLE_RANK: Record<string, number> = {
  'platform-admin': 100,
  admin: 50,
  gestor: 40,
  tecnico: 10,
  porteiro: 10,
  operador: 10,
};

function rankOf(role: string): number {
  return ROLE_RANK[role] ?? 0;
}

// Acima do próprio papel, ninguém. No mesmo nível, só admin e platform-admin
// mexem em pares; os demais, apenas em si mesmos (um gestor não troca a senha
// de outro gestor nem cria um).
function assertCanManageRole(scope: TenantScope | undefined, targetRole: string, isSelf = false): void {
  if (!scope) {
    return; // seed/uso interno
  }
  if (rankOf(targetRole) > rankOf(scope.role)) {
    throw new ForbiddenException('Você não pode gerenciar um usuário com papel superior ao seu');
  }
  const mayManagePeers = scope.role === 'platform-admin' || scope.role === 'admin';
  if (rankOf(targetRole) === rankOf(scope.role) && !mayManagePeers && !isSelf) {
    throw new ForbiddenException('Só um papel acima do seu pode gerenciar um usuário com o mesmo papel');
  }
}

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  role: string;
  phone?: string;
  companyGroupId?: string;
  branchId?: string;
  teamMemberRegistration?: string | null;
}

export interface UpdateUserInput {
  name?: string;
  email?: string;
  password?: string;
  role?: string;
  phone?: string;
  companyGroupId?: string;
  branchId?: string | null;
  teamMemberRegistration?: string | null;
}

/**
 * Público boundary de UsersModule. Other modules (Auth, QrValidation) depend
 * only on this service, never on IUserRepository directly.
 */
@Injectable()
export class UsersService {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: IUserRepository,
    @Optional()
    @InjectRepository(Branch)
    private readonly branchRepository?: Repository<Branch>,
    @Optional() private readonly sessionCache?: UserSessionCache,
    @Optional()
    @InjectRepository(WebAuthnCredential)
    private readonly webAuthnCredentials?: Repository<WebAuthnCredential>,
  ) {}

  private async assertBranchInGroup(branchId: string | null, companyGroupId: string | null): Promise<void> {
    if (!branchId || !this.branchRepository) {
      return;
    }
    const branch = await this.branchRepository.findOne({ where: { id: branchId } });
    if (!branch || branch.companyGroupId !== companyGroupId) {
      throw new BadRequestException('A filial informada não pertence ao grupo de empresas do usuário');
    }
  }

  // Um cadastro de funcionário é de uma pessoa só: duas contas ligadas à mesma
  // matrícula emprestariam a capacitação de uma para a outra.
  private async assertRegistrationFree(
    registration: string | null | undefined,
    companyGroupId: string | null,
    userId: string | null,
  ): Promise<void> {
    if (!registration) {
      return;
    }
    const taken = (await this.userRepository.findAll()).some(
      (u) => u.id !== userId && u.companyGroupId === companyGroupId && u.teamMemberRegistration === registration,
    );
    if (taken) {
      throw new ConflictException('Este cadastro de funcionário já está ligado a outro usuário');
    }
  }

  async findAll(scope?: TenantScope): Promise<User[]> {
    const users = await this.userRepository.findAll(scope);
    return filterOwnedByScope(users, scope);
  }

  async findById(id: string, scope?: TenantScope): Promise<User | null> {
    const user = await this.userRepository.findById(id);
    if (!user) {
      return null;
    }
    assertOwnedByScope(user, scope, NOT_FOUND_MESSAGE);
    return user;
  }

  findByEmail(email: string): Promise<User | null> {
    return this.userRepository.findByEmail(email);
  }

  // `scope` é quem está cadastrando (via API) — usado só para preencher
  // companyGroupId por padrão quando o DTO não o informa (um admin/gestor
  // cadastra dentro do próprio grupo sem precisar escolher). Ausente no
  // seed, que sempre informa o grupo explicitamente.
  async create(data: CreateUserInput, scope?: TenantScope): Promise<User> {
    const existing = await this.userRepository.findByEmail(data.email);
    if (existing) {
      throw new ConflictException('Este email já está em uso');
    }

    assertCanManageRole(scope, data.role);
    const { companyGroupId, branchId } = resolveTenancy(data.role, data.companyGroupId, data.branchId, scope);
    await this.assertBranchInGroup(branchId, companyGroupId);

    await this.assertRegistrationFree(data.teamMemberRegistration, companyGroupId, null);

    const passwordHash = await bcrypt.hash(data.password, SALT_ROUNDS);
    return this.userRepository.create({
      name: data.name,
      email: data.email,
      passwordHash,
      role: data.role,
      phone: data.phone,
      companyGroupId,
      branchId,
      teamMemberRegistration: data.teamMemberRegistration ?? null,
    });
  }

  async update(id: string, data: UpdateUserInput, scope?: TenantScope, actorId?: string): Promise<User> {
    const current = await this.userRepository.findById(id);
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);
    const isSelf = actorId === id;
    assertCanManageRole(scope, current.role, isSelf);
    if (data.role !== undefined) {
      assertCanManageRole(scope, data.role, isSelf);
    }

    if (data.email !== undefined) {
      const existing = await this.userRepository.findByEmail(data.email);
      if (existing && existing.id !== id) {
        throw new ConflictException('Este email já está em uso');
      }
    }

    const nextRole = data.role ?? current.role;
    const { companyGroupId, branchId } = resolveTenancy(
      nextRole,
      data.companyGroupId ?? current.companyGroupId ?? undefined,
      data.branchId !== undefined ? data.branchId : current.branchId ?? undefined,
      scope,
    );
    await this.assertBranchInGroup(branchId, companyGroupId);
    await this.assertRegistrationFree(data.teamMemberRegistration, companyGroupId, id);

    const passwordHash = data.password
      ? await bcrypt.hash(data.password, SALT_ROUNDS)
      : undefined;

    const updated = await this.userRepository.update(id, {
      name: data.name,
      email: data.email,
      passwordHash,
      role: data.role,
      phone: data.phone,
      companyGroupId,
      branchId,
      teamMemberRegistration: data.teamMemberRegistration,
    });

    this.sessionCache?.invalidate(id);
    if (!updated) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return updated;
  }

  async delete(id: string, scope?: TenantScope): Promise<void> {
    const current = await this.userRepository.findById(id);
    if (!current) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(current, scope, NOT_FOUND_MESSAGE);
    assertCanManageRole(scope, current.role);

    const deleted = await this.userRepository.delete(id);
    this.sessionCache?.invalidate(id);
    if (!deleted) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    // A chave pública da biometria é dado do titular: não fica órfã no banco.
    await this.webAuthnCredentials?.delete({ userId: id });
  }

  validatePassword(plainTextPassword: string, passwordHash: string): Promise<boolean> {
    return bcrypt.compare(plainTextPassword, passwordHash);
  }
}

// platform-admin nunca tem grupo/filial; qualquer outro papel precisa de um
// grupo — do DTO, ou (padrão) o do próprio admin/gestor que está
// cadastrando/editando. Um admin/gestor não-platform-admin nunca pode
// escolher um `companyGroupId` diferente do próprio — isso moveria o
// usuário pra outro tenant, exatamente a relação entre tenants que este
// sistema não permite; só platform-admin pode apontar pra um grupo
// qualquer (é o único papel sem um grupo "próprio" pra comparar).
function resolveTenancy(
  role: string,
  requestedCompanyGroupId: string | undefined,
  requestedBranchId: string | null | undefined,
  scope: TenantScope | undefined,
): { companyGroupId: string | null; branchId: string | null } {
  if (role === 'platform-admin') {
    return { companyGroupId: null, branchId: null };
  }

  if (
    scope &&
    scope.role !== 'platform-admin' &&
    requestedCompanyGroupId !== undefined &&
    requestedCompanyGroupId !== scope.companyGroupId
  ) {
    throw new BadRequestException(
      'Você não pode atribuir um usuário a outro grupo de empresas',
    );
  }

  const companyGroupId = requestedCompanyGroupId ?? scope?.companyGroupId ?? null;
  if (!companyGroupId) {
    throw new BadRequestException(
      'Informe o grupo de empresas para este usuário',
    );
  }
  // Ator restrito a uma filial só cadastra/edita usuários da própria filial.
  const branchId =
    scope && scope.role !== 'platform-admin' && scope.branchId
      ? scope.branchId
      : requestedBranchId ?? null;
  return { companyGroupId, branchId };
}
