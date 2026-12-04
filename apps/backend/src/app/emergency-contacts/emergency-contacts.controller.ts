import { Can } from '../auth/permissions';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { type AuthenticatedUser } from '../auth/jwt-payload.interface';
import { scopeFromUser } from '../auth/tenant-scope';
import { EmergencyContactsService } from './emergency-contacts.service';
import { CreateEmergencyContactDto } from './dto/create-emergency-contact.dto';
import { UpdateEmergencyContactDto } from './dto/update-emergency-contact.dto';
import { EmergencyContact } from './entities/emergency-contact.entity';

/**
 * Cadastro da brigada de emergência — quem recebe SMS/WhatsApp quando uma
 * evacuação é acionada (ver EvacuationModule). Toda a rota exige login de
 * verdade (JwtAuthGuard), mesma exigência de CompanyLocationsModule. Edição
 * e exclusão exigem papel de admin ou gestor.
 */
@Controller('emergency-contacts')
@UseGuards(JwtAuthGuard)
export class EmergencyContactsController {
  constructor(private readonly emergencyContactsService: EmergencyContactsService) {}

  @Get()
  findAll(@CurrentUser() currentUser: AuthenticatedUser): Promise<EmergencyContact[]> {
    return this.emergencyContactsService.findAll(scopeFromUser(currentUser));
  }

  @Can('cadastro.alterar')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() dto: CreateEmergencyContactDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<EmergencyContact> {
    return this.emergencyContactsService.create(dto, scopeFromUser(currentUser));
  }

  @Can('cadastro.alterar')
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmergencyContactDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<EmergencyContact> {
    return this.emergencyContactsService.update(id, dto, scopeFromUser(currentUser));
  }

  @Can('cadastro.alterar')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<void> {
    return this.emergencyContactsService.delete(id, scopeFromUser(currentUser));
  }
}
