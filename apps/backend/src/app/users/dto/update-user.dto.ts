import { IsEmail, IsIn, IsOptional, MaxLength, IsString, IsUUID, Matches, MinLength } from 'class-validator';
import { USER_ROLES } from './create-user.dto';
import { REGISTRATION_FORMAT } from '../../common/url-params';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  // bcrypt ignora o que passa de 72 bytes.
  @MaxLength(72)
  password?: string;

  @IsOptional()
  @IsIn(USER_ROLES)
  role?: string;

  @IsOptional()
  @Matches(/^\+?[1-9]\d{7,14}$/)
  phone?: string;

  @IsOptional()
  @IsUUID()
  companyGroupId?: string;

  // Aceita `null` de propósito (além de omitido): omitido mantém a filial
  // atual, `null` explícito limpa a restrição (usuário passa a enxergar
  // todas as filiais do grupo) — ver UsersService.update().
  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  // Matrícula do cadastro de funcionário desta pessoa; `null` desfaz o vínculo.
  @IsOptional()
  @Matches(REGISTRATION_FORMAT)
  teamMemberRegistration?: string | null;
}
