import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChecklistItem } from '../checklist-items/entities/checklist-item.entity';
import { Company } from '../companies/entities/company.entity';
import { CompanyLocation } from '../company-locations/entities/company-location.entity';
import { EmergencyContact } from '../emergency-contacts/entities/emergency-contact.entity';
import { EvacuationAlert } from '../evacuation/entities/evacuation-alert.entity';
import { WorkPermitSignature } from '../work-permit-signatures/entities/work-permit-signature.entity';
import { Employee } from '../employees/entities/employee.entity';
import { TeamMember } from '../team-members/entities/team-member.entity';
import { User } from '../users/entities/user.entity';
import { WorkPermit } from '../work-permits/entities/work-permit.entity';
import { Branch } from './entities/branch.entity';

/**
 * Checa se um grupo/filial ainda tem algo vinculado, pra bloquear a
 * exclusão em vez de deixar órfãos (companyGroupId/branchId apontando pra
 * algo que não existe mais). Registra as entidades das outras camadas
 * direto aqui (`TypeOrmModule.forFeature` de novo, mesma tabela) em vez de
 * importar UsersModule/TeamMembersModule/WorkPermitsModule/EmployeesModule
 * — evitaria um ciclo, já que esses módulos importam TenancyModule.
 */
@Injectable()
export class TenancyReferenceGuardService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(TeamMember) private readonly teamMembers: Repository<TeamMember>,
    @InjectRepository(WorkPermit) private readonly workPermits: Repository<WorkPermit>,
    @InjectRepository(Employee) private readonly employees: Repository<Employee>,
    @InjectRepository(Branch) private readonly branches: Repository<Branch>,
    @InjectRepository(CompanyLocation) private readonly locations: Repository<CompanyLocation>,
    @InjectRepository(EmergencyContact) private readonly contacts: Repository<EmergencyContact>,
    @InjectRepository(ChecklistItem) private readonly checklistItems: Repository<ChecklistItem>,
    @InjectRepository(EvacuationAlert) private readonly alerts: Repository<EvacuationAlert>,
    @InjectRepository(WorkPermitSignature) private readonly signatures: Repository<WorkPermitSignature>,
    @InjectRepository(Company) private readonly companies: Repository<Company>,
  ) {}

  async companyGroupHasReferences(companyGroupId: string): Promise<boolean> {
    const counts = await Promise.all([
      this.branches.count({ where: { companyGroupId } }),
      this.users.count({ where: { companyGroupId } }),
      this.teamMembers.count({ where: { companyGroupId } }),
      this.workPermits.count({ where: { companyGroupId } }),
      this.employees.count({ where: { companyGroupId } }),
      this.locations.count({ where: { companyGroupId } }),
      this.contacts.count({ where: { companyGroupId } }),
      this.checklistItems.count({ where: { companyGroupId } }),
      this.alerts.count({ where: { companyGroupId } }),
      this.signatures.count({ where: { companyGroupId } }),
      this.companies.count({ where: { companyGroupId } }),
    ]);
    return counts.some((count) => count > 0);
  }

  async branchHasReferences(branchId: string): Promise<boolean> {
    const counts = await Promise.all([
      this.users.count({ where: { branchId } }),
      this.teamMembers.count({ where: { branchId } }),
      this.workPermits.count({ where: { branchId } }),
      this.employees.count({ where: { branchId } }),
      this.locations.count({ where: { branchId } }),
      this.contacts.count({ where: { branchId } }),
      this.checklistItems.count({ where: { branchId } }),
      this.alerts.count({ where: { branchId } }),
      this.signatures.count({ where: { branchId } }),
    ]);
    return counts.some((count) => count > 0);
  }
}
