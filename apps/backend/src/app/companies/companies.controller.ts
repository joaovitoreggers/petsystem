import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { type AuthenticatedUser } from '../auth/jwt-payload.interface';
import { scopeFromUser } from '../auth/tenant-scope';
import { CompaniesService } from './companies.service';
import { CreateCompanyDto, UpdateCompanyDto } from './dto/company.dto';
import { CreateWorkTeamDto, UpdateWorkTeamDto } from './dto/work-team.dto';
import { Company } from './entities/company.entity';
import { WorkTeam } from './entities/work-team.entity';
import { WorkTeamsService } from './work-teams.service';

/**
 * Cadastro de empresas dos funcionários (ex.: Alfa, Beta). Leitura para
 * qualquer sessão (o assistente e a tela de Funcionários precisam da
 * lista); escrita só admin/gestor, como o resto dos cadastros.
 */
@Controller('companies')
@UseGuards(JwtAuthGuard)
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser): Promise<Company[]> {
    return this.companiesService.findAll(scopeFromUser(user));
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles('admin', 'gestor')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateCompanyDto, @CurrentUser() user: AuthenticatedUser): Promise<Company> {
    return this.companiesService.create(dto, scopeFromUser(user));
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles('admin', 'gestor')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCompanyDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Company> {
    return this.companiesService.update(id, dto, scopeFromUser(user));
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles('admin', 'gestor')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser): Promise<void> {
    return this.companiesService.delete(id, scopeFromUser(user));
  }
}

/** Equipes de cada empresa (ex.: Alfa → Manutenção). Mesmas regras de acesso. */
@Controller('work-teams')
@UseGuards(JwtAuthGuard)
export class WorkTeamsController {
  constructor(private readonly workTeamsService: WorkTeamsService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser): Promise<WorkTeam[]> {
    return this.workTeamsService.findAll(scopeFromUser(user));
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles('admin', 'gestor')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateWorkTeamDto, @CurrentUser() user: AuthenticatedUser): Promise<WorkTeam> {
    return this.workTeamsService.create(dto, scopeFromUser(user));
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles('admin', 'gestor')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWorkTeamDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<WorkTeam> {
    return this.workTeamsService.update(id, dto, scopeFromUser(user));
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles('admin', 'gestor')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser): Promise<void> {
    return this.workTeamsService.delete(id, scopeFromUser(user));
  }
}
