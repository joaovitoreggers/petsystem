import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Not, Repository } from 'typeorm';
import { TenantScope, tenantWhere } from '../../auth/tenant-scope';
import { WorkPermit } from '../entities/work-permit.entity';
import { findGasViolations } from '../gas-limits';
import {
  AddReadingData,
  AfterInsert,
  CloseWorkPermitData,
  CreateWorkPermitData,
  IWorkPermitRepository,
} from './work-permit-repository.interface';

@Injectable()
export class WorkPermitRepository implements IWorkPermitRepository {
  constructor(
    @InjectRepository(WorkPermit)
    private readonly repository: Repository<WorkPermit>,
  ) {}

  findAll(scope?: TenantScope): Promise<WorkPermit[]> {
    return this.repository.find({
      where: tenantWhere(scope),
      order: { date: 'DESC', start: 'DESC' },
    });
  }

  findById(id: string): Promise<WorkPermit | null> {
    return this.repository.findOneBy({ id });
  }

  async create(data: CreateWorkPermitData, afterInsert?: AfterInsert): Promise<WorkPermit> {
    return this.repository.manager.transaction(async (manager) => {
      let id = data.id;
      if (!id) {
        // Serializa só a numeração: dois técnicos emitindo ao mesmo tempo
        // recebiam o mesmo "próximo número" e, como `save` com um id
        // existente faz UPDATE, uma PET sobrescrevia a outra em silêncio. O
        // lock dura até o fim da transação e é liberado sozinho.
        await manager.query('SELECT pg_advisory_xact_lock($1)', [PET_ID_LOCK]);
        id = await this.nextId(manager);
      }
      const permit = await this.insert(manager, data, id);
      await afterInsert?.(permit, manager);
      return permit;
    });
  }

  private async insert(manager: EntityManager, data: CreateWorkPermitData, id: string): Promise<WorkPermit> {
    const permit = manager.create(WorkPermit, {
      id,
      draftId: data.draftId ?? null,
      areas: data.areas,
      location: data.location,
      unit: data.unit,
      companyGroupId: data.companyGroupId ?? null,
      branchId: data.branchId ?? null,
      teamSize: data.teamSize,
      date: data.date,
      start: data.start,
      end: data.end ?? '',
      timeLabel: data.timeLabel ?? data.start,
      technician: data.technician,
      status: data.status ?? 'aberta',
      coordinates: data.coordinates ?? '',
      gas: data.gas,
      readings: data.readings,
      atmosphereAlerts: data.atmosphereAlerts,
      alarm: data.alarm ?? false,
      durationMinutes: data.durationMinutes,
      criticalAlerts: data.criticalAlerts,
      team: data.team,
      companyPhone: data.companyPhone,
      description: data.description,
      serviceType: data.serviceType,
      executingCompany: data.executingCompany,
      plannedStart: data.plannedStart,
      plannedEnd: data.plannedEnd,
      checklist: data.checklist,
      fireWatchRounds: data.fireWatchRounds,
      validUntil: data.validUntil,
      hazards: data.hazards,
      o2Cause: data.o2Cause,
    });
    // `insert`, não `save`: com um id repetido isto falha em vez de
    // sobrescrever a PET existente.
    await manager.insert(WorkPermit, permit);
    return permit;
  }

  async close(id: string, data: CloseWorkPermitData): Promise<WorkPermit | null> {
    // Condição no próprio UPDATE: de dois encerramentos simultâneos, só um
    // encontra a PET ainda não encerrada.
    const result = await this.repository.update(
      { id, status: Not('fechada') },
      {
        status: 'fechada',
        end: data.end,
        durationMinutes: data.durationMinutes,
        closeReason: data.reason,
        closedBy: data.closedBy,
      },
    );
    if (!result.affected) {
      return null;
    }
    return this.repository.findOneBy({ id });
  }

  async addReading(id: string, data: AddReadingData): Promise<WorkPermit | null> {
    // Trava a linha: duas medições simultâneas na mesma PET não podem
    // sobrescrever o histórico uma da outra (leitura-modificação-escrita).
    return this.repository.manager.transaction(async (manager) => {
      const permit = await manager.findOne(WorkPermit, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!permit) {
        return null;
      }
      const { o2, co, h2s, lel } = data.gas;
      const time = new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: APP_TIMEZONE,
      });
      const cause = data.o2Cause?.trim();
      const text = `O₂ ${o2.toFixed(1)}% · CO ${co.toFixed(0)} ppm · H₂S ${h2s.toFixed(1)} ppm · LEL ${lel.toFixed(0)}%${cause ? ` · causa do O₂: ${cause}` : ''}`;
      const violations = findGasViolations(data.gas, time);
      permit.gas = data.gas;
      permit.o2Cause = cause || null;
      permit.readings = [...(permit.readings ?? []), { time, text }];
      permit.atmosphereAlerts = [...violations, ...(permit.atmosphereAlerts ?? [])];
      permit.alarm = violations.length > 0;
      return manager.save(permit);
    });
  }

  async setWatchTokenHash(id: string, hash: string): Promise<void> {
    await this.repository.update({ id }, { watchTokenHash: hash });
  }

  findByWatchTokenHash(hash: string): Promise<WorkPermit | null> {
    return this.repository.findOneBy({ watchTokenHash: hash });
  }

  async savePhoto(id: string, mime: string, data: Buffer): Promise<WorkPermit | null> {
    const result = await this.repository.update({ id }, { photoMime: mime, photoData: data });
    if (!result.affected) {
      return null;
    }
    return this.repository.findOneBy({ id });
  }

  async findPhoto(id: string): Promise<{ mime: string; data: Buffer } | null> {
    const permit = await this.repository
      .createQueryBuilder('permit')
      .addSelect('permit.photoData')
      .where('permit.id = :id', { id })
      .getOne();
    if (!permit?.photoMime || !permit.photoData) {
      return null;
    }
    return { mime: permit.photoMime, data: permit.photoData };
  }

  async updateTenancy(
    id: string,
    data: { companyGroupId: string | null; branchId: string | null },
  ): Promise<WorkPermit | null> {
    const permit = await this.repository.findOneBy({ id });
    if (!permit) {
      return null;
    }
    permit.companyGroupId = data.companyGroupId;
    permit.branchId = data.branchId;
    return this.repository.save(permit);
  }

  private async nextId(manager: EntityManager): Promise<string> {
    const year = new Intl.DateTimeFormat('en-CA', { year: 'numeric', timeZone: APP_TIMEZONE }).format(new Date());
    const prefix = `PET-${year}-`;
    // Só a última linha do ano (e não a tabela inteira): ordena por tamanho
    // e depois por texto para que o 10000 venha depois do 9999.
    const rows: { id: string }[] = await manager.query(
      'SELECT id FROM work_permits WHERE id LIKE $1 ORDER BY LENGTH(id) DESC, id DESC LIMIT 1',
      [`${prefix}%`],
    );
    const last = rows[0];
    const current = last ? Number(last.id.slice(prefix.length)) : 0;
    const next = (Number.isNaN(current) ? 0 : current) + 1;
    return `${prefix}${String(next).padStart(4, '0')}`;
  }
}

const APP_TIMEZONE = process.env.APP_TIMEZONE || 'America/Sao_Paulo';
const PET_ID_LOCK = 7_301_001;
