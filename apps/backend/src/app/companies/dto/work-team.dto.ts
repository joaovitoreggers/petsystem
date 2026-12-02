import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class CreateWorkTeamDto {
  @IsUUID()
  companyId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;
}

export class UpdateWorkTeamDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;
}
