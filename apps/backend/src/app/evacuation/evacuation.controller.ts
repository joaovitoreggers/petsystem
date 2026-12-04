import { Can } from '../auth/permissions';
import { Throttle } from '@nestjs/throttler';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { type AuthenticatedUser } from '../auth/jwt-payload.interface';
import { scopeFromUser } from '../auth/tenant-scope';
import { TriggerEvacuationDto } from './dto/trigger-evacuation.dto';
import { EvacuationService } from './evacuation.service';
import { ActiveEvacuation, PublicEvacuationStatus, TriggerEvacuationResult } from './evacuation.types';
import { PublicTokenParam } from '../common/url-params';

@Controller('evacuation')
export class EvacuationController {
  constructor(private readonly evacuationService: EvacuationService) {}

  // Qualquer perfil pode pedir a evacuação; declarar o fim dela, não (ver a
  // matriz em auth/permissions.ts). Cada acionamento dispara SMS/WhatsApp
  // para a brigada inteira.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('trigger')
  @HttpCode(HttpStatus.OK)
  @Can('evacuacao.disparar')
  @UseGuards(JwtAuthGuard)
  trigger(
    @Body() dto: TriggerEvacuationDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<TriggerEvacuationResult> {
    return this.evacuationService.trigger(dto.workPermitId ?? null, scopeFromUser(currentUser));
  }

  // Alertas ainda não encerrados do próprio grupo/filial: é por aqui que quem
  // pode encerrar enxerga o que outro aparelho disparou.
  @Get('active')
  @Can('evacuacao.encerrar')
  @UseGuards(JwtAuthGuard)
  active(@CurrentUser() currentUser: AuthenticatedUser): Promise<ActiveEvacuation[]> {
    return this.evacuationService.listActive(scopeFromUser(currentUser));
  }

  @Post(':id/resolve')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Can('evacuacao.encerrar')
  @UseGuards(JwtAuthGuard)
  resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<void> {
    return this.evacuationService.resolve(id, scopeFromUser(currentUser));
  }

  // Rota pública de propósito — é o link que vai no SMS/WhatsApp, aberto
  // por alguém da brigada que não necessariamente tem login no sistema. O
  // token aleatório do link é a própria autorização — ver
  // EvacuationService.getPublicStatus.
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('public/:token')
  async publicStatus(@Param('token', PublicTokenParam) token: string): Promise<PublicEvacuationStatus> {
    const status = await this.evacuationService.getPublicStatus(token);
    if (!status) {
      throw new NotFoundException('Alerta de evacuação não encontrado');
    }
    return status;
  }
}
