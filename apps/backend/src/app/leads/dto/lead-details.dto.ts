import { IsEmail, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export const COMPANY_SIZES = ['ate-50', '51-200', '201-1000', 'mais-1000'] as const;
export const COMPANY_SEGMENTS = [
  'agroindustria',
  'cooperativa',
  'alimentos',
  'industria',
  'construcao',
  'mineracao-energia',
  'outro',
] as const;

/** Dados opcionais que o visitante preenche ao sair do sandbox. */
export class LeadDetailsDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(160) company?: string;
  @IsOptional() @IsString() @MaxLength(120) jobTitle?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsIn(COMPANY_SEGMENTS) segment?: (typeof COMPANY_SEGMENTS)[number];
  @IsOptional() @IsIn(COMPANY_SIZES) size?: (typeof COMPANY_SIZES)[number];
  @IsOptional() @IsString() @MaxLength(1000) goal?: string;
}
