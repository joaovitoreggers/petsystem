import { TenantScope, tenantWhere } from '../../auth/tenant-scope';
import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities/user.entity';
import {
  CreateUserData,
  IUserRepository,
  UpdateUserData,
} from './user-repository.interface';

@Injectable()
export class UserRepository implements IUserRepository {
  constructor(
    @InjectRepository(User)
    private readonly repository: Repository<User>,
  ) {}

  findAll(scope?: TenantScope): Promise<User[]> {
    return this.repository.find({ where: tenantWhere(scope), order: { name: 'ASC' } });
  }

  findById(id: string): Promise<User | null> {
    return this.repository.findOneBy({ id });
  }

  findByEmail(email: string): Promise<User | null> {
    // Sem diferenciar maiúsculas: "Joao@Empresa.com" e "joao@empresa.com"
    // são a mesma conta na hora de entrar.
    return this.repository
      .createQueryBuilder('u')
      .where('LOWER(u.email) = LOWER(:email)', { email: email.trim() })
      .getOne();
  }

  create(data: CreateUserData): Promise<User> {
    const user = this.repository.create({
      id: randomUUID(),
      name: data.name,
      email: data.email,
      password: data.passwordHash,
      role: data.role,
      phone: data.phone ?? null,
      companyGroupId: data.companyGroupId,
      branchId: data.branchId,
      teamMemberRegistration: data.teamMemberRegistration ?? null,
    });
    return this.repository.save(user);
  }

  async update(id: string, data: UpdateUserData): Promise<User | null> {
    const user = await this.repository.findOneBy({ id });
    if (!user) {
      return null;
    }
    if (data.name !== undefined) user.name = data.name;
    if (data.email !== undefined) user.email = data.email;
    if (data.passwordHash !== undefined) {
      user.password = data.passwordHash;
      user.passwordChangedAt = new Date();
    }
    if (data.role !== undefined) user.role = data.role;
    if (data.phone !== undefined) user.phone = data.phone;
    if (data.companyGroupId !== undefined) user.companyGroupId = data.companyGroupId;
    if (data.branchId !== undefined) user.branchId = data.branchId;
    if (data.teamMemberRegistration !== undefined) user.teamMemberRegistration = data.teamMemberRegistration;
    return this.repository.save(user);
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.repository.delete(id);
    return (result.affected ?? 0) > 0;
  }
}
