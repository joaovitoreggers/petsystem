import { Type } from 'class-transformer';
import { IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { WorkPermitGasReadingDto } from './create-work-permit.dto';

export class AddReadingDto {
  @ValidateNested()
  @Type(() => WorkPermitGasReadingDto)
  gas!: WorkPermitGasReadingDto;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  o2Cause?: string;
}
