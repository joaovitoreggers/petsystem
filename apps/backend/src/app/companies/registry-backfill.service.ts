import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { TeamMember } from '../team-members/entities/team-member.entity';
import { CompaniesService } from './companies.service';
import { WorkTeamsService } from './work-teams.service';

/** Separador do texto livre antigo: "Alfa · Manutenção" = empresa "Alfa", equipe "Manutenção". */
const LEGACY_SEPARATOR = /\s*[·|/]\s*/;

/**
 * Migra os funcionários que ainda só têm o texto livre `company` para o
 * cadastro de empresas/equipes. Idempotente: só toca em quem está sem
 * `companyId` e tem grupo; uma falha não derruba a subida da API.
 */
@Injectable()
export class RegistryBackfillService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RegistryBackfillService.name);

  constructor(
    @InjectRepository(TeamMember) private readonly members: Repository<TeamMember>,
    private readonly companies: CompaniesService,
    private readonly teams: WorkTeamsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.run();
    } catch (err) {
      this.logger.error('Falha ao migrar funcionários para empresas/equipes', err as Error);
    }
  }

  async run(): Promise<number> {
    const pending = await this.members.find({
      where: { companyId: IsNull(), companyGroupId: Not(IsNull()) },
    });
    for (const member of pending) {
      const [companyName, ...rest] = member.company.split(LEGACY_SEPARATOR);
      const teamName = rest.join(' · ').trim();
      const groupId = member.companyGroupId as string;
      const name = companyName.trim();
      if (!name) continue;

      const company =
        (await this.companies.findByName(groupId, name)) ??
        (await this.companies.create({ name, isThirdParty: member.isThirdParty, companyGroupId: groupId }));
      const team = teamName
        ? ((await this.teams.findByName(company.id, teamName)) ??
          (await this.teams.create({ companyId: company.id, name: teamName })))
        : null;
      await this.members.update(
        { id: member.id },
        { companyId: company.id, teamId: team?.id ?? null, company: company.name, isThirdParty: company.isThirdParty },
      );
    }
    if (pending.length) {
      this.logger.log(`${pending.length} funcionário(s) vinculados ao cadastro de empresas/equipes`);
    }
    return pending.length;
  }
}
