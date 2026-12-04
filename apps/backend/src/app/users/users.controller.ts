import { Can } from '../auth/permissions';
import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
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
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { User } from './entities/user.entity';
import { UsersService } from './users.service';

interface UserSummaryDto {
  id: string;
  name: string;
  email: string;
  role: string;
  phone: string | null;
  companyGroupId: string | null;
  branchId: string | null;
  teamMemberRegistration: string | null;
}

function toSummary(user: User): UserSummaryDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone,
    companyGroupId: user.companyGroupId,
    branchId: user.branchId,
    teamMemberRegistration: user.teamMemberRegistration ?? null,
  };
}

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  // E-mail e telefone de colegas: só quem administra o cadastro.
  @Can('usuario.gerir')
  @Get()
  async findAll(@CurrentUser() currentUser: AuthenticatedUser): Promise<UserSummaryDto[]> {
    const users = await this.usersService.findAll(scopeFromUser(currentUser));
    return users.map(toSummary);
  }

  @Can('usuario.gerir')
  @Get(':id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<UserSummaryDto> {
    const user = await this.usersService.findById(id, scopeFromUser(currentUser));
    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }
    return toSummary(user);
  }

  @Can('usuario.gerir')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() dto: CreateUserDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<UserSummaryDto> {
    const user = await this.usersService.create(dto, scopeFromUser(currentUser));
    return toSummary(user);
  }

  @Can('usuario.gerir')
  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<UserSummaryDto> {
    const user = await this.usersService.update(id, dto, scopeFromUser(currentUser), currentUser.id);
    return toSummary(user);
  }

  @Can('usuario.gerir')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<void> {
    if (id === currentUser.id) {
      throw new ConflictException('Você não pode excluir seu próprio usuário');
    }
    await this.usersService.delete(id, scopeFromUser(currentUser));
  }
}
