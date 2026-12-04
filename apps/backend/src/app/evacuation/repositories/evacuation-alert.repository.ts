import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { TenantScope, tenantWhere } from '../../auth/tenant-scope';
import { EvacuationAlert } from '../entities/evacuation-alert.entity';
import {
  CreateEvacuationAlertData,
  IEvacuationAlertRepository,
} from './evacuation-alert-repository.interface';

@Injectable()
export class EvacuationAlertRepository implements IEvacuationAlertRepository {
  constructor(
    @InjectRepository(EvacuationAlert)
    private readonly repository: Repository<EvacuationAlert>,
  ) {}

  findById(id: string): Promise<EvacuationAlert | null> {
    return this.repository.findOneBy({ id });
  }

  findByPublicTokenHash(publicTokenHash: string): Promise<EvacuationAlert | null> {
    return this.repository.findOneBy({ publicTokenHash });
  }

  create(data: CreateEvacuationAlertData): Promise<EvacuationAlert> {
    const alert = this.repository.create({
      workPermitId: data.workPermitId,
      publicTokenHash: data.publicTokenHash,
      companyGroupId: data.companyGroupId,
      branchId: data.branchId,
      resolvedAt: null,
    });
    return this.repository.save(alert);
  }

  findUnresolved(scope: TenantScope): Promise<EvacuationAlert[]> {
    return this.repository.find({
      where: { ...tenantWhere(scope), resolvedAt: IsNull() },
      order: { triggeredAt: 'DESC' },
      take: 20,
    });
  }

  async markResolved(id: string): Promise<void> {
    await this.repository.update({ id }, { resolvedAt: new Date() });
  }
}
