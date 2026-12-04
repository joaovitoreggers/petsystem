import { IsBoolean, IsObject, IsOptional, IsString, IsUUID, Matches, MinLength } from 'class-validator';
import { REGISTRATION_FORMAT } from '../../common/url-params';

export class CreateTeamMemberDto {
  @Matches(REGISTRATION_FORMAT, {
    message: 'Matrícula: até 40 caracteres, começando por letra ou número (aceita espaço, ponto, _ e -)',
  })
  registration!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(1)
  role!: string;

  // Vínculo com o cadastro de empresas/equipes; `company` (texto livre) só
  // vale para integrações antigas que ainda não conhecem o cadastro.
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsUUID()
  teamId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  company?: string;

  @IsString()
  @MinLength(1)
  unit!: string;

  @IsOptional()
  @IsBoolean()
  isThirdParty?: boolean;

  @IsObject()
  documents!: Record<string, string>;

  // Formato E.164 (+55...) — usado para envio de código SMS/WhatsApp na
  // assinatura eletrônica de PET.
  @IsOptional()
  @Matches(/^\+?[1-9]\d{7,14}$/)
  phone?: string;
}
