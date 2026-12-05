import { Can } from '../auth/permissions';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { type AuthenticatedUser } from '../auth/jwt-payload.interface';
import { scopeFromUser } from '../auth/tenant-scope';
import { PublicSignature, toPublicSignature } from '../work-permit-signatures/public-signature';
import { WorkPermitSignaturesService } from '../work-permit-signatures/work-permit-signatures.service';
import { AddReadingDto } from './dto/add-reading.dto';
import { CloseWorkPermitDto } from './dto/close-work-permit.dto';
import { CreateWorkPermitDto } from './dto/create-work-permit.dto';
import { WorkPermit } from './entities/work-permit.entity';
import { type EmitterStatus, type OpenAlarm, WorkPermitsService } from './work-permits.service';
import { WorkPermitIdParam } from '../common/url-params';

/**
 * CRUD de PETs (Permissão de Entrada e Trabalho). Exige login de verdade
 * (JwtAuthGuard) em toda a rota — sem sessão não dá pra saber a qual tenant
 * a PET pertence; sem ela, o front-end cai no fallback local.
 */
@Controller('work-permits')
@UseGuards(JwtAuthGuard)
export class WorkPermitsController {
  constructor(
    private readonly workPermitsService: WorkPermitsService,
    private readonly workPermitSignaturesService: WorkPermitSignaturesService,
  ) {}

  @Get()
  findAll(@CurrentUser() currentUser: AuthenticatedUser): Promise<WorkPermit[]> {
    return this.workPermitsService.findAll(scopeFromUser(currentUser));
  }

  // Antes de ':id', senão "emitter-status" seria lido como o id de uma PET.
  @Can('pet.emitir')
  @Get('emitter-status')
  emitterStatus(@CurrentUser() currentUser: AuthenticatedUser): Promise<EmitterStatus> {
    return this.workPermitsService.emitterStatus(currentUser.id, scopeFromUser(currentUser));
  }

  @Can('pet.assinar')
  @Post(':id/watch-link')
  @HttpCode(HttpStatus.CREATED)
  createWatchLink(
    @Param('id', WorkPermitIdParam) id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<{ token: string; validUntil: string | null }> {
    return this.workPermitsService.createWatchToken(id, scopeFromUser(currentUser));
  }

  @Can('pet.encerrar')
  @Get(':id/open-alarm')
  openAlarm(
    @Param('id', WorkPermitIdParam) id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<OpenAlarm> {
    return this.workPermitsService.openAlarm(id, scopeFromUser(currentUser));
  }

  @Get(':id')
  async findOne(
    @Param('id', WorkPermitIdParam) id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<WorkPermit> {
    const permit = await this.workPermitsService.findById(id, scopeFromUser(currentUser));
    if (!permit) {
      throw new NotFoundException('PET não encontrada');
    }
    return permit;
  }

  @Can('pet.emitir')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() dto: CreateWorkPermitDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<WorkPermit> {
    // Pela API a PET só nasce assinada; o caminho sem assinatura do service
    // existe apenas para o seed.
    if (!dto.draftId) {
      throw new BadRequestException('A PET precisa das assinaturas do emitente e do executante');
    }
    return this.workPermitsService.create(dto, scopeFromUser(currentUser));
  }

  @Can('pet.encerrar')
  @Patch(':id/close')
  close(
    @Param('id', WorkPermitIdParam) id: string,
    @Body() dto: CloseWorkPermitDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<WorkPermit> {
    if (!dto.signatureIds?.length) {
      throw new BadRequestException('É necessário assinar o encerramento para fechar esta PET');
    }
    return this.workPermitsService.close(id, dto, scopeFromUser(currentUser));
  }

  // Foto do ponto de entrada: corpo binário (image/jpeg|png|webp), lido pelo
  // body parser `raw` configurado em main.ts. Tenant e papel seguem o resto
  // da PET.
  @Can('pet.medir')
  @Put(':id/photo')
  setPhoto(
    @Param('id', WorkPermitIdParam) id: string,
    @Req() req: Request,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<WorkPermit> {
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body)) {
      throw new BadRequestException('Envie a imagem (JPEG, PNG ou WebP) no corpo da requisição');
    }
    return this.workPermitsService.setPhoto(id, body, scopeFromUser(currentUser));
  }

  @Get(':id/photo')
  async getPhoto(
    @Param('id', WorkPermitIdParam) id: string,
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<StreamableFile> {
    const photo = await this.workPermitsService.getPhoto(id, scopeFromUser(currentUser));
    res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'private, max-age=300' });
    return new StreamableFile(photo.data);
  }

  @Can('pet.medir')
  @Patch(':id/reading')
  addReading(
    @Param('id', WorkPermitIdParam) id: string,
    @Body() dto: AddReadingDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<WorkPermit> {
    return this.workPermitsService.addReading(id, dto, scopeFromUser(currentUser));
  }

  // Trilha de auditoria da PET — quem assinou, quando, por qual método,
  // usada pela tela de detalhe.
  @Get(':id/signatures')
  findSignatures(
    @Param('id', WorkPermitIdParam) id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<PublicSignature[]> {
    return this.workPermitSignaturesService
      .findByWorkPermitId(id, scopeFromUser(currentUser))
      .then((signatures) => signatures.map(toPublicSignature));
  }
}
