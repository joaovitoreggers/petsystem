import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Branch } from './entities/branch.entity';
import { BRANCH_REPOSITORY, type IBranchRepository } from './repositories/branch-repository.interface';
import { TenancyReferenceGuardService } from './tenancy-reference-guard.service';

// 23505 = unique_violation: outro cadastro com o mesmo nome passou entre a
// checagem (sem diferenciar maiúsculas) e o insert/update.
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; driverError?: { code?: string } };
  return e?.code === '23505' || e?.driverError?.code === '23505';
}

export interface CreateBranchInput {
  companyGroupId: string;
  name: string;
}

export interface UpdateBranchInput {
  name?: string;
}

/**
 * Público boundary de filiais — controllers e outros módulos (TeamMembers,
 * WorkPermits, Users) só dependem deste service para resolver/filtrar por
 * filial, nunca do repositório diretamente.
 */
@Injectable()
export class BranchesService {
  constructor(
    @Inject(BRANCH_REPOSITORY)
    private readonly branchRepository: IBranchRepository,
    private readonly referenceGuard: TenancyReferenceGuardService,
  ) {}

  findAll(): Promise<Branch[]> {
    return this.branchRepository.findAll();
  }

  findById(id: string): Promise<Branch | null> {
    return this.branchRepository.findById(id);
  }

  async getByIdOrFail(id: string): Promise<Branch> {
    const branch = await this.branchRepository.findById(id);
    if (!branch) {
      throw new NotFoundException('Filial não encontrada');
    }
    return branch;
  }

  findByCompanyGroup(companyGroupId: string): Promise<Branch[]> {
    return this.branchRepository.findByCompanyGroup(companyGroupId);
  }

  // Usado no cadastro de PETs/funcionários (que ainda só coletam o texto
  // livre `unit`) para tentar encontrar a filial relacional correspondente,
  // sem exigir nenhuma mudança no front-end nesta fase.
  async findByCompanyGroupAndName(
    companyGroupId: string,
    name: string,
  ): Promise<Branch | null> {
    const branches = await this.branchRepository.findByCompanyGroup(companyGroupId);
    const normalized = name.trim().toLowerCase();
    return (
      branches.find((branch) => branch.name.trim().toLowerCase() === normalized) ?? null
    );
  }

  // Nome de filial é único (sem diferenciar maiúsculas) dentro do grupo: o
  // cadastro de PETs/funcionários resolve a filial pelo nome em texto livre,
  // então duas iguais tornariam essa resolução ambígua.
  private async assertNameAvailable(companyGroupId: string, name: string, ignoreId?: string): Promise<void> {
    const existing = await this.findByCompanyGroupAndName(companyGroupId, name);
    if (existing && existing.id !== ignoreId) {
      throw new ConflictException('Já existe uma filial com esse nome neste grupo de empresas');
    }
  }

  async create(data: CreateBranchInput): Promise<Branch> {
    await this.assertNameAvailable(data.companyGroupId, data.name);
    try {
      return await this.branchRepository.create({ ...data, name: data.name.trim() });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('Já existe uma filial com esse nome neste grupo de empresas');
      }
      throw err;
    }
  }

  async update(id: string, data: UpdateBranchInput): Promise<Branch> {
    if (data.name !== undefined) {
      const current = await this.getByIdOrFail(id);
      await this.assertNameAvailable(current.companyGroupId, data.name, id);
    }
    let updated: Branch | null;
    try {
      updated = await this.branchRepository.update(id, data.name !== undefined ? { ...data, name: data.name.trim() } : data);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('Já existe uma filial com esse nome neste grupo de empresas');
      }
      throw err;
    }
    if (!updated) {
      throw new NotFoundException('Filial não encontrada');
    }
    return updated;
  }

  // Bloqueia em vez de deixar órfão: uma filial com usuários, PETs ou
  // funcionários ainda vinculados não pode sumir de baixo deles.
  async delete(id: string): Promise<void> {
    await this.getByIdOrFail(id);
    const hasReferences = await this.referenceGuard.branchHasReferences(id);
    if (hasReferences) {
      throw new ConflictException(
        'Não é possível excluir: ainda há usuários, PETs ou funcionários vinculados a esta filial',
      );
    }
    await this.branchRepository.delete(id);
  }
}
