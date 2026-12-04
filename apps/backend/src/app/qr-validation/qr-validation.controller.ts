import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { type AuthenticatedUser } from '../auth/jwt-payload.interface';
import { scopeFromUser } from '../auth/tenant-scope';
import { RecordReadDto } from './dto/record-read.dto';
import { StartDetectionDto } from './dto/start-detection.dto';
import { AttemptRequester, QrValidationService } from './qr-validation.service';
import { AccessAttempt } from './access-attempt';

interface AttemptResponseDto {
  id: string;
  status: string;
  expectedCount: number;
  reads: { qrCode: string; employeeId: string | null; result: string }[];
  finalResult: string | null;
}

function toResponse(attempt: AccessAttempt): AttemptResponseDto {
  return {
    id: attempt.id,
    status: attempt.status,
    expectedCount: attempt.expectedCount,
    reads: attempt.reads,
    finalResult: attempt.finalResult,
  };
}

function requesterFrom(user: AuthenticatedUser): AttemptRequester {
  return { userId: user.id, ...scopeFromUser(user) };
}

@Controller('qr-validation/attempts')
@UseGuards(JwtAuthGuard)
export class QrValidationController {
  constructor(private readonly qrValidationService: QrValidationService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  start(@CurrentUser() currentUser: AuthenticatedUser): AttemptResponseDto {
    return toResponse(this.qrValidationService.startAttempt(requesterFrom(currentUser)));
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() currentUser: AuthenticatedUser): AttemptResponseDto {
    return toResponse(this.qrValidationService.getAttempt(id, requesterFrom(currentUser)));
  }

  @Post(':id/detection')
  startDetection(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StartDetectionDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): AttemptResponseDto {
    return toResponse(
      this.qrValidationService.startDetection(id, dto.personCount, requesterFrom(currentUser)),
    );
  }

  @Post(':id/reads')
  async recordRead(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordReadDto,
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<AttemptResponseDto> {
    const { attempt } = await this.qrValidationService.recordRead(
      id,
      dto.qrCode,
      requesterFrom(currentUser),
    );
    return toResponse(attempt);
  }
}
