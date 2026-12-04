import { Can } from '../auth/permissions';
import { Throttle } from '@nestjs/throttler';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { type AuthenticatedUser } from '../auth/jwt-payload.interface';
import { scopeFromUser } from '../auth/tenant-scope';
import { DeliveryStatus } from '../notifications/notifications.service';
import { RequestBiometricSignatureOptionsDto } from './dto/request-biometric-signature-options.dto';
import { SendOtpSignatureDto } from './dto/send-otp-signature.dto';
import { VerifyBiometricSignatureDto } from './dto/verify-biometric-signature.dto';
import { VerifyCrachaPinSignatureDto } from './dto/verify-cracha-pin-signature.dto';
import { VerifyOtpSignatureDto } from './dto/verify-otp-signature.dto';
import { PublicSignature, toPublicSignature } from './public-signature';
import { WorkPermitSignaturesService } from './work-permit-signatures.service';
import { DraftIdParam } from '../common/url-params';

/**
 * Assinatura eletrônica de PET (abertura/encerramento) — os 3 métodos
 * (biometria, crachá+PIN, SMS/WhatsApp). Nenhuma rota aqui ainda é chamada
 * pelo assistente "Nova PET" (isso é um PR seguinte); por enquanto os
 * endpoints existem para serem testados diretamente. `JwtAuthGuard` a nível
 * de classe: quem chama é sempre a sessão do técnico/gestor já logado — um
 * membro da escala (TeamMember) nunca loga separadamente, se identifica por
 * crachá+PIN ou OTP no mesmo aparelho.
 */
@Controller('work-permit-signatures')
@Can('pet.assinar')
@UseGuards(JwtAuthGuard)
export class WorkPermitSignaturesController {
  constructor(private readonly signaturesService: WorkPermitSignaturesService) {}

  @Post('biometria/options')
  @HttpCode(HttpStatus.OK)
  requestBiometricOptions(
    @Body() dto: RequestBiometricSignatureOptionsDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<{ options: PublicKeyCredentialRequestOptionsJSON; challengeId: string }> {
    return this.signaturesService.requestBiometricSignatureOptions({
      userId: currentUser.id,
      petRole: dto.petRole,
      lifecycleEvent: dto.lifecycleEvent,
      draftId: dto.draftId,
      workPermitId: dto.workPermitId,
      contentSnapshot: dto.contentSnapshot,
    });
  }

  @Post('biometria/verify')
  @HttpCode(HttpStatus.CREATED)
  verifyBiometric(
    @Body() dto: VerifyBiometricSignatureDto,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<PublicSignature> {
    return this.signaturesService.verifyBiometricSignature({
      userId: currentUser.id,
      challengeId: dto.challengeId,
      response: dto.response,
      geolocation: dto.geolocation ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      scope: scopeFromUser(currentUser),
    }).then(toPublicSignature);
  }

  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('cracha-pin/verify')
  @HttpCode(HttpStatus.CREATED)
  verifyCrachaPin(
    @Body() dto: VerifyCrachaPinSignatureDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<PublicSignature> {
    return this.signaturesService.verifyCrachaPinSignature({
      registration: dto.registration,
      pin: dto.pin,
      petRole: dto.petRole,
      lifecycleEvent: dto.lifecycleEvent,
      draftId: dto.draftId,
      workPermitId: dto.workPermitId,
      contentSnapshot: dto.contentSnapshot,
      geolocation: dto.geolocation ?? null,
      scope: scopeFromUser(currentUser),
    }).then(toPublicSignature);
  }

  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('otp/send')
  @HttpCode(HttpStatus.OK)
  sendOtp(
    @Body() dto: SendOtpSignatureDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<{ otpId: string; delivery: DeliveryStatus; devCode?: string }> {
    return this.signaturesService.sendOtpSignatureCode({
      currentUserId: currentUser.id,
      petRole: dto.petRole,
      lifecycleEvent: dto.lifecycleEvent,
      registration: dto.registration,
      channel: dto.channel,
      draftId: dto.draftId,
      workPermitId: dto.workPermitId,
      contentSnapshot: dto.contentSnapshot,
      scope: scopeFromUser(currentUser),
    });
  }

  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('otp/verify')
  @HttpCode(HttpStatus.CREATED)
  verifyOtp(
    @Body() dto: VerifyOtpSignatureDto,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<PublicSignature> {
    return this.signaturesService.verifyOtpSignatureCode({
      currentUserId: currentUser.id,
      otpId: dto.otpId,
      code: dto.code,
      geolocation: dto.geolocation ?? null,
      ip: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      scope: scopeFromUser(currentUser),
    }).then(toPublicSignature);
  }

  // Reexibe assinaturas de abertura já coletadas para um draftId — usado
  // pelo assistente se a pessoa voltar/avançar no passo de assinatura sem
  // perder o que já foi assinado.
  @Get('draft/:draftId')
  findByDraftId(
    @Param('draftId', DraftIdParam) draftId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<PublicSignature[]> {
    return this.signaturesService
      .findByDraftId(draftId, scopeFromUser(currentUser))
      .then((signatures) => signatures.map(toPublicSignature));
  }
}
