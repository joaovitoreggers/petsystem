import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { WorkPermitChecklistAnswer, type WorkPermitTeamRole } from '../entities/work-permit.entity';

export class WorkPermitGasReadingDto {
  @IsNumber()
  o2!: number;

  @IsNumber()
  co!: number;

  @IsNumber()
  h2s!: number;

  @IsNumber()
  lel!: number;
}

export class WorkPermitCriticalAlertDto {
  @IsString()
  @MinLength(1)
  employeeName!: string;

  @IsString()
  @MinLength(1)
  registration!: string;

  @IsString()
  @MinLength(1)
  documentName!: string;

  @IsString()
  @MinLength(1)
  message!: string;

  @IsString()
  timestamp!: string;
}

export class WorkPermitTeamMemberDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(1)
  registration!: string;

  @IsString()
  @MinLength(1)
  role!: string;

  @IsIn(['equipe', 'vigia', 'resgate'])
  petRole!: WorkPermitTeamRole;
}

export class WorkPermitFireWatchRoundDto {
  @IsString()
  hora!: string;

  @IsString()
  nome!: string;
}

export class WorkPermitHazardDto {
  @IsString()
  @MaxLength(60)
  id!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  hazard!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  control!: string;
}

export class CreateWorkPermitDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  areas!: string[];

  @IsString()
  @MinLength(1)
  location!: string;

  @IsString()
  @MinLength(1)
  unit!: string;

  @IsInt()
  @Min(0)
  teamSize!: number;

  @IsString()
  date!: string;

  @IsString()
  start!: string;

  // Amarra esta PET às assinaturas eletrônicas já coletadas no assistente
  // (emitente + executante) — ver WorkPermitsService.create() e
  // WorkPermitSignaturesService.requireDraftSignatures(). Sem draftId, cai
  // no comportamento legado (usa `technician` do corpo diretamente) — só
  // usado pelo seed e por criações antigas fora do assistente novo.
  @IsOptional()
  @IsString()
  draftId?: string;

  // Derivado da assinatura do emitente quando `draftId` está presente
  // (nunca confiado do cliente nesse caso) — só é de fato usado quando não
  // há draftId (caminho legado).
  @IsOptional()
  @IsString()
  technician?: string;

  @IsOptional()
  @IsString()
  coordinates?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => WorkPermitGasReadingDto)
  gas?: WorkPermitGasReadingDto;

  @IsOptional()
  @IsBoolean()
  alarm?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkPermitCriticalAlertDto)
  criticalAlerts?: WorkPermitCriticalAlertDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkPermitTeamMemberDto)
  team?: WorkPermitTeamMemberDto[];

  @IsOptional()
  @IsString()
  companyPhone?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  serviceType?: string;

  @IsOptional()
  @IsString()
  executingCompany?: string;

  @IsOptional()
  @IsString()
  plannedStart?: string;

  @IsOptional()
  @IsString()
  plannedEnd?: string;

  @IsOptional()
  @IsObject()
  checklist?: Record<string, WorkPermitChecklistAnswer>;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkPermitFireWatchRoundDto)
  fireWatchRounds?: WorkPermitFireWatchRoundDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => WorkPermitHazardDto)
  hazards?: WorkPermitHazardDto[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  o2Cause?: string;
}
