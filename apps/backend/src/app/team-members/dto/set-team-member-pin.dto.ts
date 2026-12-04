import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class SetTeamMemberPinDto {
  @Matches(/^\d{4,6}$/, { message: 'O PIN deve ter de 4 a 6 dígitos numéricos' })
  pin!: string;

  // Código enviado ao telefone do funcionário.
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'O código tem 6 dígitos' })
  code?: string;

  // Obrigatório quando não há código (só admin/gestor).
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
