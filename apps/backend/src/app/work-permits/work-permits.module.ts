import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChecklistItemsModule } from '../checklist-items/checklist-items.module';
import { EvacuationAlertsModule } from '../evacuation/evacuation-alerts.module';
import { TeamMembersModule } from '../team-members/team-members.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { WorkPermitSignaturesModule } from '../work-permit-signatures/work-permit-signatures.module';
import { UsersModule } from '../users/users.module';
import { WatchController } from './watch.controller';
import { WorkPermit } from './entities/work-permit.entity';
import { WORK_PERMIT_REPOSITORY } from './repositories/work-permit-repository.interface';
import { WorkPermitRepository } from './repositories/work-permit.repository';
import { WorkPermitsController } from './work-permits.controller';
import { WorkPermitsService } from './work-permits.service';

@Module({
  imports: [TypeOrmModule.forFeature([WorkPermit]), TenancyModule, WorkPermitSignaturesModule, TeamMembersModule, ChecklistItemsModule, UsersModule, EvacuationAlertsModule],
  controllers: [WorkPermitsController, WatchController],
  providers: [
    { provide: WORK_PERMIT_REPOSITORY, useClass: WorkPermitRepository },
    WorkPermitsService,
  ],
  exports: [WorkPermitsService],
})
export class WorkPermitsModule {}
