import { Controller, Get, Header, NotFoundException, Param } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PublicTokenParam } from '../common/url-params';
import { type WatchView, WorkPermitsService } from './work-permits.service';

/**
 * Link do vigia: rota pública de propósito, só de leitura. O segredo aleatório
 * do link é a autorização e vale enquanto a PET está em vigor.
 */
@Controller('watch')
export class WatchController {
  constructor(private readonly workPermitsService: WorkPermitsService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @Get(':token')
  async view(@Param('token', PublicTokenParam) token: string): Promise<WatchView> {
    const view = await this.workPermitsService.watchView(token);
    if (!view) {
      throw new NotFoundException('Este link não vale mais');
    }
    return view;
  }
}
