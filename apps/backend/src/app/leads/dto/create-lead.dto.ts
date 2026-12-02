import { IsEmail, IsIn, IsOptional, MaxLength } from 'class-validator';

export const LEAD_PROFILES = ['admin', 'tecnico', 'gestor', 'platform-admin'] as const;

export class CreateLeadDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /** Perfil escolhido no sandbox (só para contexto do contato comercial). */
  @IsOptional()
  @IsIn(LEAD_PROFILES)
  profile?: (typeof LEAD_PROFILES)[number];
}
