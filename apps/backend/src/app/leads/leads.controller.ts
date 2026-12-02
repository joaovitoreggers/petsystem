import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CreateLeadDto } from './dto/create-lead.dto';
import { LeadDetailsDto } from './dto/lead-details.dto';
import { LeadsService } from './leads.service';

@Controller('leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  // Público (o visitante ainda não tem conta). Limite baixo por IP contra abuso.
  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async create(@Body() dto: CreateLeadDto): Promise<{ accepted: true }> {
    await this.leads.capture(dto);
    // Não revela se o envio falhou/duplicou: o visitante não depende disso.
    return { accepted: true };
  }

  @Post('details')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async details(@Body() dto: LeadDetailsDto): Promise<{ accepted: true }> {
    await this.leads.captureDetails(dto);
    return { accepted: true };
  }
}
