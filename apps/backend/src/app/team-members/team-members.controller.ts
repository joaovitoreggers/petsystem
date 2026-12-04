import { Can, roleCan } from '../auth/permissions';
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
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { type AuthenticatedUser } from '../auth/jwt-payload.interface';
import { scopeFromUser } from '../auth/tenant-scope';
import { type DeliveryStatus } from '../notifications/notifications.service';
import { CreateTeamMemberDto } from './dto/create-team-member.dto';
import { SendTeamMemberPinCodeDto } from './dto/send-team-member-pin-code.dto';
import { SetTeamMemberPinDto } from './dto/set-team-member-pin.dto';
import { UpdateTeamMemberDto } from './dto/update-team-member.dto';
import { TeamMember } from './entities/team-member.entity';
import { isFit } from './fitness';
import { TeamMemberPinService } from './team-member-pin.service';
import { TeamMembersService } from './team-members.service';
import { RegistrationParam } from '../common/url-params';

type PublicTeamMember = Omit<TeamMember, 'pinHash' | 'pinSetAt' | 'pinSetBy' | 'pinSetMethod' | 'pinSetReason'> & {
  // Só diz se há como assinar (PIN ou telefone), para a tela avisar ao montar a equipe.
  canSign: boolean;
};

// `pinHash` nunca deve sair do backend — mesmo padrão de toSummary() em
// UsersController, que esconde `password`. A trilha do PIN também fica aqui.
function toPublic(member: TeamMember): PublicTeamMember {
  const {
    pinHash,
    pinSetAt: _pinSetAt,
    pinSetBy: _pinSetBy,
    pinSetMethod: _pinSetMethod,
    pinSetReason: _pinSetReason,
    ...rest
  } = member;
  return { ...rest, canSign: !!pinHash || !!rest.phone };
}

type RestrictedTeamMember = Omit<PublicTeamMember, 'canSign'> & { fit: boolean };

function toRestricted(member: PublicTeamMember): RestrictedTeamMember {
  const { canSign: _canSign, ...rest } = member;
  return { ...rest, phone: null, documents: {}, fit: isFit(member.documents) };
}

/**
 * Cadastro de funcionários (registro de trabalhadores autorizados do SESMT).
 * Toda a rota exige login de verdade (JwtAuthGuard) — sem sessão não dá pra
 * saber a qual tenant o registro pertence. Quem faz o quê está na matriz de
 * auth/permissions.ts.
 */
@Controller('team-members')
@UseGuards(JwtAuthGuard)
export class TeamMembersController {
  constructor(
    private readonly teamMembersService: TeamMembersService,
    private readonly pinService: TeamMemberPinService,
  ) {}

  // Telefone e validade de ASO/NR (dado ligado à saúde) só para quem tem
  // `funcionario.dados`; os demais recebem apenas apto / não apto.
  @Get()
  async findAll(@CurrentUser() currentUser: AuthenticatedUser): Promise<(PublicTeamMember | RestrictedTeamMember)[]> {
    const members = await this.teamMembersService.findAll(scopeFromUser(currentUser));
    if (roleCan(currentUser.role, 'funcionario.dados')) {
      return members.map(toPublic);
    }
    return members.map((member) => toRestricted(toPublic(member)));
  }

  @Can('funcionario.cadastrar')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: CreateTeamMemberDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<PublicTeamMember> {
    const member = await this.teamMembersService.create(dto, scopeFromUser(currentUser));
    return toPublic(member);
  }

  @Can('funcionario.alterar')
  @Patch(':registration')
  async update(
    @Param('registration', RegistrationParam) registration: string,
    @Body() dto: UpdateTeamMemberDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<PublicTeamMember> {
    const member = await this.teamMembersService.update(registration, dto, scopeFromUser(currentUser));
    return toPublic(member);
  }

  // Envia ao telefone do funcionário o código que autoriza definir o PIN.
  @Can('funcionario.pin')
  @Post(':registration/pin/code')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  sendPinCode(
    @Param('registration', RegistrationParam) registration: string,
    @Body() dto: SendTeamMemberPinCodeDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<{ delivery: DeliveryStatus; devCode?: string }> {
    return this.pinService.sendCode(registration, dto.channel, {
      userId: currentUser.id,
      scope: scopeFromUser(currentUser),
    });
  }

  // Rota própria, separada de update(): o técnico define o PIN com o código do
  // funcionário, sem alçada sobre o resto do cadastro.
  @Can('funcionario.pin')
  @Patch(':registration/pin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setPin(
    @Param('registration', RegistrationParam) registration: string,
    @Body() dto: SetTeamMemberPinDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<void> {
    await this.pinService.setPin(registration, dto, {
      userId: currentUser.id,
      scope: scopeFromUser(currentUser),
    });
  }

  @Can('funcionario.alterar')
  @Delete(':registration')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('registration', RegistrationParam) registration: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<void> {
    return this.teamMembersService.delete(registration, scopeFromUser(currentUser));
  }
}
