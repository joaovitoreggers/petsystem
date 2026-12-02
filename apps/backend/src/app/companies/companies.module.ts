import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TeamMember } from '../team-members/entities/team-member.entity';
import { CompaniesController, WorkTeamsController } from './companies.controller';
import { CompaniesService } from './companies.service';
import { Company } from './entities/company.entity';
import { WorkTeam } from './entities/work-team.entity';
import { RegistryBackfillService } from './registry-backfill.service';
import { WorkTeamsService } from './work-teams.service';

// TeamMember entra aqui só para contar vínculos antes de excluir e para
// propagar renomeações — o TeamMembersModule é quem importa este módulo,
// nunca o contrário.
@Module({
  imports: [TypeOrmModule.forFeature([Company, WorkTeam, TeamMember])],
  controllers: [CompaniesController, WorkTeamsController],
  providers: [CompaniesService, WorkTeamsService, RegistryBackfillService],
  exports: [CompaniesService, WorkTeamsService],
})
export class CompaniesModule {}
