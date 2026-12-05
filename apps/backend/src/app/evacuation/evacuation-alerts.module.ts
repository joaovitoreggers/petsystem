import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EvacuationAlert } from './entities/evacuation-alert.entity';
import { EVACUATION_ALERT_REPOSITORY } from './repositories/evacuation-alert-repository.interface';
import { EvacuationAlertRepository } from './repositories/evacuation-alert.repository';

/** Só o acesso aos alertas, para quem precisa saber se há um alarme em aberto. */
@Module({
  imports: [TypeOrmModule.forFeature([EvacuationAlert])],
  providers: [{ provide: EVACUATION_ALERT_REPOSITORY, useClass: EvacuationAlertRepository }],
  exports: [EVACUATION_ALERT_REPOSITORY],
})
export class EvacuationAlertsModule {}
