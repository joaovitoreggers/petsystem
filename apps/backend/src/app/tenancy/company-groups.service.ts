import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyGroup } from './entities/company-group.entity';
import {
  COMPANY_GROUP_REPOSITORY,
  ICompanyGroupRepository,
} from './repositories/company-group-repository.interface';
import { TenancyReferenceGuardService } from './tenancy-reference-guard.service';

// 23505 = unique_violation: outro cadastro com o mesmo nome passou entre a
// checagem (sem diferenciar maiúsculas) e o insert/update.
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; driverError?: { code?: string } };
  return e?.code === '23505' || e?.driverError?.code === '23505';
}

export interface CreateCompanyGroupInput {
  name: string;
}

export interface UpdateCompanyGroupInput {
  name?: string;
}

/**
 * Público boundary de grupos de empresas (tenants) — controllers e outros
 * módulos só dependem deste service.
 */
@Injectable()
export class CompanyGroupsService {
  constructor(
    @Inject(COMPANY_GROUP_REPOSITORY)
    private readonly companyGroupRepository: ICompanyGroupRepository,
    private readonly referenceGuard: TenancyReferenceGuardService,
  ) {}

  findAll(): Promise<CompanyGroup[]> {
    return this.companyGroupRepository.findAll();
  }

  findById(id: string): Promise<CompanyGroup | null> {
    return this.companyGroupRepository.findById(id);
  }

  async getByIdOrFail(id: string): Promise<CompanyGroup> {
    const group = await this.companyGroupRepository.findById(id);
    if (!group) {
      throw new NotFoundException('Grupo de empresas não encontrado');
    }
    return group;
  }

  private async assertNameAvailable(name: string, ignoreId?: string): Promise<void> {
    const normalized = name.trim().toLowerCase();
    const groups = await this.companyGroupRepository.findAll();
    const clash = groups.find((g) => g.name.trim().toLowerCase() === normalized && g.id !== ignoreId);
    if (clash) {
      throw new ConflictException('Já existe um grupo de empresas com esse nome');
    }
  }

  async create(data: CreateCompanyGroupInput): Promise<CompanyGroup> {
    await this.assertNameAvailable(data.name);
    try {
      return await this.companyGroupRepository.create({ ...data, name: data.name.trim() });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('Já existe um grupo de empresas com esse nome');
      }
      throw err;
    }
  }

  async update(id: string, data: UpdateCompanyGroupInput): Promise<CompanyGroup> {
    if (data.name !== undefined) {
      await this.assertNameAvailable(data.name, id);
    }
    let updated: CompanyGroup | null;
    try {
      updated = await this.companyGroupRepository.update(id, data.name !== undefined ? { ...data, name: data.name.trim() } : data);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('Já existe um grupo de empresas com esse nome');
      }
      throw err;
    }
    if (!updated) {
      throw new NotFoundException('Grupo de empresas não encontrado');
    }
    return updated;
  }

  // Bloqueia em vez de deixar órfão: um grupo com filiais, usuários, PETs
  // ou funcionários ainda vinculados não pode sumir de baixo deles.
  async delete(id: string): Promise<void> {
    await this.getByIdOrFail(id);
    const hasReferences = await this.referenceGuard.companyGroupHasReferences(id);
    if (hasReferences) {
      throw new ConflictException(
        'Não é possível excluir: ainda há filiais, usuários, PETs ou funcionários vinculados a este grupo',
      );
    }
    await this.companyGroupRepository.delete(id);
  }
}
