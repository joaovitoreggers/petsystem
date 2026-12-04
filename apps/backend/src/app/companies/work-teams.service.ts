import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantScope } from '../auth/tenant-scope';
import { TeamMember } from '../team-members/entities/team-member.entity';
import { cleanName, CompaniesService, groupWhere, inScope, isUniqueViolation } from './companies.service';
import { WorkTeam } from './entities/work-team.entity';

const NOT_FOUND_MESSAGE = 'Equipe não encontrada';
const DUPLICATE_MESSAGE = 'Essa empresa já tem uma equipe com esse nome';

/** Equipes de cada empresa (ex.: Alfa → Manutenção). */
@Injectable()
export class WorkTeamsService {
  constructor(
    @InjectRepository(WorkTeam) private readonly teams: Repository<WorkTeam>,
    @InjectRepository(TeamMember) private readonly members: Repository<TeamMember>,
    private readonly companiesService: CompaniesService,
  ) {}

  findAll(scope?: TenantScope): Promise<WorkTeam[]> {
    return this.teams.find({ where: groupWhere(scope), order: { name: 'ASC' } });
  }

  async findById(id: string, scope?: TenantScope): Promise<WorkTeam | null> {
    const team = await this.teams.findOneBy({ id });
    return team && inScope(team, scope) ? team : null;
  }

  findByName(companyId: string, name: string): Promise<WorkTeam | null> {
    return this.teams
      .createQueryBuilder('t')
      .where('t.company_id = :companyId', { companyId })
      .andWhere('lower(t.name) = lower(:name)', { name: cleanName(name) })
      .getOne();
  }

  async create(data: { companyId: string; name: string }, scope?: TenantScope): Promise<WorkTeam> {
    const company = await this.companiesService.findById(data.companyId, scope);
    if (!company) {
      throw new BadRequestException('Empresa não encontrada');
    }
    const name = cleanName(data.name);
    if (!name) {
      throw new BadRequestException('Informe o nome da equipe');
    }
    if (await this.findByName(company.id, name)) {
      throw new ConflictException(DUPLICATE_MESSAGE);
    }
    try {
      return await this.teams.save(
        this.teams.create({ companyGroupId: company.companyGroupId, companyId: company.id, name }),
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException(DUPLICATE_MESSAGE);
      throw err;
    }
  }

  /** Só o nome muda: trocar a empresa de uma equipe desfaria o vínculo dos funcionários dela. */
  async update(id: string, data: { name?: string }, scope?: TenantScope): Promise<WorkTeam> {
    const team = await this.requireOwned(id, scope);
    if (data.name !== undefined) {
      const name = cleanName(data.name);
      if (!name) throw new BadRequestException('Informe o nome da equipe');
      const same = await this.findByName(team.companyId, name);
      if (same && same.id !== team.id) {
        throw new ConflictException(DUPLICATE_MESSAGE);
      }
      team.name = name;
    }
    return this.teams.save(team);
  }

  async delete(id: string, scope?: TenantScope): Promise<void> {
    const team = await this.requireOwned(id, scope);
    const members = await this.members.countBy({ teamId: team.id });
    if (members > 0) {
      throw new ConflictException(
        `A equipe ainda tem ${members} funcionário(s) vinculado(s): mude o vínculo deles antes de excluir`,
      );
    }
    await this.teams.delete({ id: team.id });
  }

  private async requireOwned(id: string, scope?: TenantScope): Promise<WorkTeam> {
    const team = await this.findById(id, scope);
    if (!team) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return team;
  }
}
