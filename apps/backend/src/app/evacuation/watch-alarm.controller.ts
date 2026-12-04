import { Controller, Get, Header, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PublicTokenParam } from '../common/url-params';
import { EvacuationService } from './evacuation.service';
import { WatchAlarmStatus } from './evacuation.types';

/**
 * Alarme da tela do vigia (NR-33 33.5.7.2). Rota pública de propósito: o
 * segredo do link da PET é a autorização, e só serve para pedir a retirada —
 * declarar o fim dela continua exigindo login.
 */
@Controller('watch/:token/alarm')
export class WatchAlarmController {
  constructor(private readonly evacuationService: EvacuationService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @Get()
  status(@Param('token', PublicTokenParam) token: string): Promise<WatchAlarmStatus> {
    return this.evacuationService.watchAlarmStatus(token);
  }

  // Cada alarme novo dispara SMS/WhatsApp para a brigada inteira.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post()
  trigger(@Param('token', PublicTokenParam) token: string): Promise<WatchAlarmStatus> {
    return this.evacuationService.triggerFromWatch(token);
  }
}
