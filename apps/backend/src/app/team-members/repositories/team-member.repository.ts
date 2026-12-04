import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { TenantScope, tenantWhere } from '../../auth/tenant-scope';
import { TeamMember } from '../entities/team-member.entity';
import {
  CreateTeamMemberData,
  ITeamMemberRepository,
  UpdateTeamMemberData,
} from './team-member-repository.interface';

@Injectable()
export class TeamMemberRepository implements ITeamMemberRepository {
  constructor(
    @InjectRepository(TeamMember)
    private readonly repository: Repository<TeamMember>,
  ) {}

  findAll(scope?: TenantScope): Promise<TeamMember[]> {
    return this.repository.find({ where: tenantWhere(scope), order: { name: 'ASC' } });
  }

  findByRegistration(registration: string, companyGroupId?: string | null): Promise<TeamMember | null> {
    if (companyGroupId === undefined) {
      return this.repository.findOne({ where: { registration }, order: { createdAt: 'ASC' } });
    }
    return this.repository.findOneBy({
      registration,
      companyGroupId: companyGroupId === null ? IsNull() : companyGroupId,
    });
  }

  create(data: CreateTeamMemberData): Promise<TeamMember> {
    const member = this.repository.create({
      id: randomUUID(),
      registration: data.registration,
      name: data.name,
      role: data.role,
      company: data.company,
      companyId: data.companyId ?? null,
      teamId: data.teamId ?? null,
      unit: data.unit,
      companyGroupId: data.companyGroupId ?? null,
      branchId: data.branchId ?? null,
      isThirdParty: data.isThirdParty ?? false,
      documents: data.documents,
      phone: data.phone ?? null,
    });
    // `insert`, não `save`: a matrícula é a chave primária e `save` com uma
    // matrícula existente sobrescreveria o funcionário (corrida entre dois
    // cadastros simultâneos). Duplicada, o insert falha e o service responde
    // 409.
    return this.repository.insert(member).then(() => member);
  }

  async update(id: string, data: UpdateTeamMemberData): Promise<TeamMember | null> {
    const member = await this.repository.findOneBy({ id });
    if (!member) {
      return null;
    }
    if (data.name !== undefined) member.name = data.name;
    if (data.role !== undefined) member.role = data.role;
    if (data.company !== undefined) member.company = data.company;
    if (data.companyId !== undefined) member.companyId = data.companyId;
    if (data.teamId !== undefined) member.teamId = data.teamId;
    if (data.unit !== undefined) member.unit = data.unit;
    if (data.companyGroupId !== undefined) member.companyGroupId = data.companyGroupId;
    if (data.branchId !== undefined) member.branchId = data.branchId;
    if (data.isThirdParty !== undefined) member.isThirdParty = data.isThirdParty;
    if (data.documents !== undefined) member.documents = data.documents;
    if (data.phone !== undefined) member.phone = data.phone;
    if (data.pinHash !== undefined) member.pinHash = data.pinHash;
    if (data.pinSetAt !== undefined) member.pinSetAt = data.pinSetAt;
    if (data.pinSetBy !== undefined) member.pinSetBy = data.pinSetBy;
    if (data.pinSetMethod !== undefined) member.pinSetMethod = data.pinSetMethod;
    if (data.pinSetReason !== undefined) member.pinSetReason = data.pinSetReason;
    return this.repository.save(member);
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.repository.delete({ id });
    return (result.affected ?? 0) > 0;
  }
}
