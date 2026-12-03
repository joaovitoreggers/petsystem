import { IsString, MaxLength, MinLength } from 'class-validator';

export class RecordReadDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  qrCode!: string;
}
