import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantScope } from '../auth/tenant-scope';
import { TeamMember } from '../team-members/entities/team-member.entity';
import { Company } from './entities/company.entity';
import { WorkTeam } from './entities/work-team.entity';

const NOT_FOUND_MESSAGE = 'Empresa não encontrada';

export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; driverError?: { code?: string } };
  return e?.code === '23505' || e?.driverError?.code === '23505';
}

/** Nome sem espaços nas pontas e com espaços internos únicos. */
export function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/**
 * Cadastro de empresas dos funcionários, por grupo de empresas (tenant).
 * Empresas e equipes são do grupo inteiro (não de uma filial): quem está
 * preso a uma filial enxerga as do grupo dele, e só admin/gestor escrevem
 * (ver CompaniesController).
 */
@Injectable()
export class CompaniesService {
  constructor(
    @InjectRepository(Company) private readonly companies: Repository<Company>,
    @InjectRepository(WorkTeam) private readonly teams: Repository<WorkTeam>,
    @InjectRepository(TeamMember) private readonly members: Repository<TeamMember>,
  ) {}

  findAll(scope?: TenantScope): Promise<Company[]> {
    return this.companies.find({
      where: groupWhere(scope),
      order: { name: 'ASC' },
    });
  }

  async findById(id: string, scope?: TenantScope): Promise<Company | null> {
    const company = await this.companies.findOneBy({ id });
    if (!company || !inScope(company, scope)) {
      return null;
    }
    return company;
  }

  /** Acha por nome (sem diferenciar maiúsculas) dentro do grupo — usado pelo backfill/seed. */
  findByName(companyGroupId: string, name: string): Promise<Company | null> {
    return this.companies
      .createQueryBuilder('c')
      .where('c.company_group_id = :companyGroupId', { companyGroupId })
      .andWhere('lower(c.name) = lower(:name)', { name: cleanName(name) })
      .getOne();
  }

  async create(
    data: { name: string; isThirdParty?: boolean; companyGroupId?: string | null },
    scope?: TenantScope,
  ): Promise<Company> {
    const companyGroupId = data.companyGroupId ?? scope?.companyGroupId ?? null;
    if (!companyGroupId) {
      throw new BadRequestException('Não foi possível determinar o grupo de empresas deste cadastro');
    }
    const name = cleanName(data.name);
    if (!name) {
      throw new BadRequestException('Informe o nome da empresa');
    }
    if (await this.findByName(companyGroupId, name)) {
      throw new ConflictException('Já existe uma empresa com esse nome');
    }
    try {
      return await this.companies.save(
        this.companies.create({ companyGroupId, name, isThirdParty: data.isThirdParty ?? false }),
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException('Já existe uma empresa com esse nome');
      throw err;
    }
  }

  async update(
    id: string,
    data: { name?: string; isThirdParty?: boolean },
    scope?: TenantScope,
  ): Promise<Company> {
    const company = await this.requireOwned(id, scope);
    if (data.name !== undefined) {
      const name = cleanName(data.name);
      if (!name) throw new BadRequestException('Informe o nome da empresa');
      const same = await this.findByName(company.companyGroupId, name);
      if (same && same.id !== company.id) {
        throw new ConflictException('Já existe uma empresa com esse nome');
      }
      company.name = name;
    }
    if (data.isThirdParty !== undefined) company.isThirdParty = data.isThirdParty;
    const saved = await this.companies.save(company);
    // Os funcionários guardam o nome e o "terceiro" da empresa para exibição
    // e para os fluxos que ainda leem esses campos: acompanham o cadastro.
    await this.members.update(
      { companyId: saved.id },
      { company: saved.name, isThirdParty: saved.isThirdParty },
    );
    return saved;
  }

  async delete(id: string, scope?: TenantScope): Promise<void> {
    const company = await this.requireOwned(id, scope);
    const [teams, members] = await Promise.all([
      this.teams.countBy({ companyId: company.id }),
      this.members.countBy({ companyId: company.id }),
    ]);
    if (teams > 0) {
      throw new ConflictException(
        `A empresa ainda tem ${teams} equipe(s): exclua as equipes antes de excluir a empresa`,
      );
    }
    if (members > 0) {
      throw new ConflictException(
        `A empresa ainda tem ${members} funcionário(s) vinculado(s): mude o vínculo deles antes de excluir`,
      );
    }
    await this.companies.delete({ id: company.id });
  }

  private async requireOwned(id: string, scope?: TenantScope): Promise<Company> {
    const company = await this.findById(id, scope);
    if (!company) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return company;
  }
}

/**
 * Empresas e equipes pertencem ao grupo, não a uma filial: o recorte é só
 * pelo grupo (platform-admin vê tudo; quem não tem grupo não vê nada).
 */
export function groupWhere(scope?: TenantScope): { companyGroupId?: string } | undefined {
  if (!scope || scope.role === 'platform-admin') {
    return undefined;
  }
  return { companyGroupId: scope.companyGroupId ?? '00000000-0000-0000-0000-000000000000' };
}

export function inScope(record: { companyGroupId: string }, scope?: TenantScope): boolean {
  if (!scope || scope.role === 'platform-admin') {
    return true;
  }
  return !!scope.companyGroupId && record.companyGroupId === scope.companyGroupId;
}
