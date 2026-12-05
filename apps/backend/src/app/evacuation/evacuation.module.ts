import { Module } from '@nestjs/common';
import { EmergencyContactsModule } from '../emergency-contacts/emergency-contacts.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { WorkPermitsModule } from '../work-permits/work-permits.module';
import { EvacuationAlertsModule } from './evacuation-alerts.module';
import { EvacuationController } from './evacuation.controller';
import { EvacuationService } from './evacuation.service';
import { WatchAlarmController } from './watch-alarm.controller';

@Module({
  imports: [
    EvacuationAlertsModule,
    WorkPermitsModule,
    EmergencyContactsModule,
    NotificationsModule,
  ],
  controllers: [EvacuationController, WatchAlarmController],
  providers: [
    EvacuationService,
  ],
})
export class EvacuationModule {}
