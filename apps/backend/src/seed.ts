import { assertDemoSeedAllowed } from './demo-seed-guard';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app/app.module';
import { BranchesService } from './app/tenancy/branches.service';
import { CompanyGroupsService } from './app/tenancy/company-groups.service';
import { EmployeesService } from './app/employees/employees.service';
import { UsersService } from './app/users/users.service';
import { WorkPermitsService } from './app/work-permits/work-permits.service';
import { RegistryBackfillService } from './app/companies/registry-backfill.service';
import { TeamMembersService } from './app/team-members/team-members.service';
import { CompanyLocationsService } from './app/company-locations/company-locations.service';
import { EmergencyContactsService } from './app/emergency-contacts/emergency-contacts.service';
import { ChecklistItemsService } from './app/checklist-items/checklist-items.service';

const DEMO_GROUP_NAME = 'Cooperativa Agroindustrial Exemplo';
const DEMO_BRANCH_NAMES = [
  'Matelândia',
  'Medianeira',
  'Céu Azul',
  'Itaipulândia',
  'Missal',
];

const SEED_USERS = [
  {
    name: 'Root Platform',
    email: 'platform-admin@petsystem.local',
    password: 'senha123',
    role: 'platform-admin',
  },
  {
    name: 'Default Doorkeeper',
    email: 'porteiro@petsystem.local',
    password: 'senha123',
    role: 'porteiro',
  },
  {
    name: 'Operador Backup',
    email: 'operador@petsystem.local',
    password: 'senha123',
    role: 'operador',
  },
  {
    name: 'Beatriz M. Exemplo',
    email: 'gestor@petsystem.local',
    password: 'senha123',
    role: 'gestor',
  },
];

// Funcionários de campo — validados pelo QrValidationModule, não fazem
// login. As duas permissões são independentes uma da outra (ver o exemplo
// abaixo: cada combinação relevante aparece pelo menos uma vez).
const SEED_EMPLOYEES = [
  {
    name: 'João Ferreira',
    role: 'tecnico_seguranca',
    canAccessRiskAreas: true,
    canPerformCorrectiveService: true,
  },
  {
    name: 'Marcos Lima',
    role: 'operador_de_campo',
    canAccessRiskAreas: true,
    canPerformCorrectiveService: false,
  },
  {
    name: 'Patricia Alves',
    role: 'estagiaria',
    canAccessRiskAreas: false,
    canPerformCorrectiveService: false,
  },
];

// Mesmos dados que já apareciam mockados no front-end (apps/frontend/src/app/pet/pet-mock-data.ts)
// — viram o estado inicial do banco para que a tela não mude visualmente ao trocar o mock local
// pela chamada real à API.
const SEED_WORK_PERMITS = [
  { id: 'PET-2026-0418', areas: ['confinado'], location: 'Silo de milho 04 · Matelândia', unit: 'Matelândia', teamSize: 3, date: '2026-09-05', start: '09:42', end: '', timeLabel: '09:42', technician: 'B. Exemplo', status: 'aberta' as const, coordinates: '-25.2531, -53.9927', gas: { o2: 20.8, co: 2, h2s: 0.2, lel: 1 } },
  { id: 'PET-2026-0417', areas: ['confinado', 'eletrico'], location: 'Elevatória da ETE · Medianeira', unit: 'Medianeira', teamSize: 2, date: '2026-09-05', start: '08:15', end: '', timeLabel: '08:15', technician: 'R. Hoffmann', status: 'aberta' as const, coordinates: '-25.2952, -54.0940', gas: { o2: 20.1, co: 6, h2s: 11.4, lel: 3 }, alarm: true },
  { id: 'PET-2026-0416', areas: ['confinado', 'altura'], location: 'Casa de caldeiras 02 · Matelândia', unit: 'Matelândia', teamSize: 4, date: '2026-09-05', start: '07:30', end: '', timeLabel: '07:30', technician: 'B. Exemplo', status: 'aberta' as const, coordinates: '-25.2540, -53.9911', gas: { o2: 20.9, co: 14, h2s: 0, lel: 4 } },
  { id: 'PET-2026-0415', areas: ['eletrico', 'maquinas'], location: 'Túnel de congelamento · Matelândia', unit: 'Matelândia', teamSize: 2, date: '2026-09-04', start: '13:20', end: '15:30', timeLabel: 'ontem', technician: 'B. Exemplo', status: 'fechada' as const, coordinates: '', durationMinutes: 130 },
  { id: 'PET-2026-0414', areas: ['altura'], location: 'Torre de resfriamento · Céu Azul', unit: 'Céu Azul', teamSize: 3, date: '2026-09-04', start: '08:05', end: '12:40', timeLabel: 'ontem', technician: 'A. Beal', status: 'fechada' as const, coordinates: '', durationMinutes: 275 },
  { id: 'PET-2026-0412', areas: ['confinado'], location: 'Moega de recebimento 01 · Missal', unit: 'Missal', teamSize: 5, date: '2026-09-02', start: '14:10', end: '14:36', timeLabel: '02/09', technician: 'A. Beal', status: 'ocorrencia' as const, coordinates: '', durationMinutes: 26 },
  { id: 'PET-2026-0410', areas: ['maquinas'], location: 'Linha de extrusão · Itaipulândia', unit: 'Itaipulândia', teamSize: 2, date: '2026-09-01', start: '09:00', end: '10:48', timeLabel: '01/09', technician: 'R. Hoffmann', status: 'fechada' as const, coordinates: '', durationMinutes: 108 },
  { id: 'PET-2026-0409', areas: ['confinado'], location: 'Silo de soja 09 · Itaipulândia', unit: 'Itaipulândia', teamSize: 4, date: '2026-08-31', start: '07:15', end: '11:05', timeLabel: '31/08', technician: 'R. Hoffmann', status: 'fechada' as const, coordinates: '', durationMinutes: 230 },
  { id: 'PET-2026-0405', areas: ['maquinas'], location: 'Oficina de manutenção · Matelândia', unit: 'Matelândia', teamSize: 2, date: '2026-08-28', start: '13:40', end: '16:10', timeLabel: '28/08', technician: 'B. Exemplo', status: 'fechada' as const, coordinates: '', durationMinutes: 150 },
  { id: 'PET-2026-0398', areas: ['confinado', 'maquinas'], location: 'Tanque de efluente 02 · Medianeira', unit: 'Medianeira', teamSize: 3, date: '2026-08-27', start: '08:30', end: '08:52', timeLabel: '27/08', technician: 'A. Beal', status: 'ocorrencia' as const, coordinates: '', durationMinutes: 22 },
  { id: 'PET-2026-0392', areas: ['altura', 'eletrico'], location: 'Subestação — pórtico 1 · Céu Azul', unit: 'Céu Azul', teamSize: 3, date: '2026-08-22', start: '07:50', end: '12:20', timeLabel: '22/08', technician: 'R. Hoffmann', status: 'fechada' as const, coordinates: '', durationMinutes: 270 },
  { id: 'PET-2026-0385', areas: ['maquinas'], location: 'Linha de abate — nória · Matelândia', unit: 'Matelândia', teamSize: 2, date: '2026-08-18', start: '15:10', end: '17:25', timeLabel: '18/08', technician: 'B. Exemplo', status: 'fechada' as const, coordinates: '', durationMinutes: 135 },
];

// Um local por nome de site distinto que já aparece em SEED_WORK_PERMITS
// acima, com a(s) mesma(s) área(s) de risco daquela PET — dá ao cadastro
// de locais um ponto de partida real em vez de uma tela vazia, e permite
// escolher "Silo de milho 04" no assistente e já vir com NR-33 marcado.
const SEED_COMPANY_LOCATIONS = [
  { name: 'Silo de milho 04', riskAreas: ['confinado'], unit: 'Matelândia' },
  { name: 'Elevatória da ETE', riskAreas: ['confinado', 'eletrico'], unit: 'Medianeira' },
  { name: 'Casa de caldeiras 02', riskAreas: ['confinado', 'altura'], unit: 'Matelândia' },
  { name: 'Túnel de congelamento', riskAreas: ['eletrico', 'maquinas'], unit: 'Matelândia' },
  { name: 'Torre de resfriamento', riskAreas: ['altura'], unit: 'Céu Azul' },
  { name: 'Moega de recebimento 01', riskAreas: ['confinado'], unit: 'Missal' },
  { name: 'Linha de extrusão', riskAreas: ['maquinas'], unit: 'Itaipulândia' },
  { name: 'Silo de soja 09', riskAreas: ['confinado'], unit: 'Itaipulândia' },
  { name: 'Oficina de manutenção', riskAreas: ['maquinas'], unit: 'Matelândia' },
  { name: 'Tanque de efluente 02', riskAreas: ['confinado', 'maquinas'], unit: 'Medianeira' },
  { name: 'Subestação — pórtico 1', riskAreas: ['altura', 'eletrico'], unit: 'Céu Azul' },
  { name: 'Linha de abate — nória', riskAreas: ['maquinas'], unit: 'Matelândia' },
];

// Números fictícios (o DDD 45 é real — Cascavel/PR — mas a linha não é),
// só para o cadastro não começar vazio. Trocar por gente de verdade antes
// de configurar o Twilio de verdade.
const SEED_EMERGENCY_CONTACTS = [
  { name: 'Rafael Hoffmann · SESMT', phone: '+5545999010001' },
  { name: 'Adriana Beal · SESMT', phone: '+5545999010002' },
];

// Exemplos de itens que a própria empresa acrescentaria além do mínimo fixo de
// cada NR (ver comentário em CHECKLISTS, pet-mock-data.ts) — só pra a aba
// "Checklist" não começar vazia; não é lista oficial de norma nenhuma.
const SEED_CHECKLIST_ITEMS = [
  { riskAreaId: 'confinado', label: 'Silo identificado com placa de numeração atualizada?' },
  { riskAreaId: 'altura', label: 'Talabarte duplo (Y) disponível para troca de ponto de ancoragem?' },
];

const SEED_TEAM_MEMBERS = [
  { name: 'Jonas R. Kirchner', registration: '04812', role: 'Mecânico industrial', company: 'Exemplo · Manutenção', unit: 'Matelândia', documents: { ASO: '2027-03-14', 'NR-33': '2027-02-08', 'NR-35': '2026-11-21', 'NR-12': '2027-05-30' } },
  { name: 'Elaine M. Sobczak', registration: '07330', role: 'Eletricista', company: 'Termoeletro Ltda', unit: 'Medianeira', isThirdParty: true, documents: { ASO: '2027-01-09', 'NR-10': '2026-09-26', 'NR-33': '2026-09-14', 'NR-35': '2027-07-02' } },
  { name: 'Cleiton A. Ferraz', registration: '09104', role: 'Auxiliar de manutenção', company: 'Termoeletro Ltda', unit: 'Medianeira', isThirdParty: true, documents: { ASO: '2026-07-22', 'NR-33': '2026-05-05', 'NR-12': '2026-12-03' } },
  { name: 'Marcos D. Wolff', registration: '05221', role: 'Operador de silo · vigia', company: 'Exemplo · Armazéns', unit: 'Matelândia', documents: { ASO: '2027-04-18', 'NR-33': '2027-01-30', 'NR-35': '2026-12-12' } },
  { name: 'Alan P. Kuhn', registration: '06712', role: 'Soldador · vigia de fogo', company: 'Exemplo · Manutenção', unit: 'Matelândia', documents: { ASO: '2026-09-19', 'NR-18': '2027-03-03', 'NR-33': '2026-10-08', 'NR-35': '2027-02-14' } },
  { name: 'Rafael Hoffmann', registration: '02988', role: 'Téc. Segurança do Trabalho', company: 'Exemplo · SESMT', unit: 'Medianeira', documents: { ASO: '2027-06-11', 'NR-33': '2027-06-11', 'NR-33 Supervisor': '2027-06-11', 'NR-35': '2027-06-11', 'NR-10': '2027-04-25' } },
  { name: 'Adriana Beal', registration: '03540', role: 'Téc. Segurança do Trabalho', company: 'Exemplo · SESMT', unit: 'Céu Azul', documents: { ASO: '2027-02-27', 'NR-33': '2026-09-28', 'NR-35': '2027-01-16' } },
  { name: 'Diego F. Ostrovski', registration: '08455', role: 'Montador industrial', company: 'Altura Serviços ME', unit: 'Céu Azul', isThirdParty: true, documents: { ASO: '2026-10-30', 'NR-35': '2026-09-11', 'NR-18': '2027-01-22' } },
  { name: 'Simone K. Bertoldi', registration: '07106', role: 'Operadora de ETE', company: 'Exemplo · Utilidades', unit: 'Medianeira', documents: { ASO: '2027-05-08', 'NR-33': '2027-03-19' } },
  { name: 'Vilmar J. Radaelli', registration: '01877', role: 'Mecânico de extrusão', company: 'Exemplo · Manutenção', unit: 'Itaipulândia', documents: { ASO: '2026-08-14', 'NR-12': '2026-06-27', 'NR-33': '2027-04-02' } },
  { name: 'Patrícia L. Menegat', registration: '09630', role: 'Caldeireira', company: 'Exemplo · Utilidades', unit: 'Matelândia', documents: { ASO: '2027-07-21', 'NR-18': '2026-09-29', 'NR-13': '2027-02-05' } },
  { name: 'Éder S. Vasconcelos', registration: '08201', role: 'Eletricista de manutenção', company: 'Exemplo · Manutenção', unit: 'Missal', documents: { ASO: '2027-01-25', 'NR-10': '2027-08-09', 'NR-35': '2026-09-23', 'NR-12': '2027-03-11' } },
];

const SUPERVISOR_REGISTRATION = '02988';

async function seedTenancy(
  usersService: UsersService,
  companyGroupsService: CompanyGroupsService,
  branchesService: BranchesService,
): Promise<{ groupId: string; branchIdByName: Map<string, string> }> {
  const existingGroups = await companyGroupsService.findAll();
  let group = existingGroups.find((g) => g.name === DEMO_GROUP_NAME);
  // Banco já semeado com outro nome de demonstração: renomeia o grupo do
  // gestor de demonstração em vez de criar um segundo.
  if (!group) {
    const gestor = await usersService.findByEmail('gestor@petsystem.local');
    const previous = existingGroups.find((g) => g.id === gestor?.companyGroupId);
    if (previous) {
      group = await companyGroupsService.update(previous.id, { name: DEMO_GROUP_NAME });
      Logger.log(`Company group renamed: ${group.name}`);
    }
  }
  if (!group) {
    group = await companyGroupsService.create({ name: DEMO_GROUP_NAME });
    Logger.log(`Company group created: ${group.name}`);
  } else {
    Logger.log(`Company group already exists, skipping: ${group.name}`);
  }

  const existingBranches = await branchesService.findByCompanyGroup(group.id);
  const branchIdByName = new Map(existingBranches.map((b) => [b.name, b.id]));
  for (const name of DEMO_BRANCH_NAMES) {
    if (branchIdByName.has(name)) {
      Logger.log(`Branch already exists, skipping: ${name}`);
      continue;
    }
    const branch = await branchesService.create({ companyGroupId: group.id, name });
    branchIdByName.set(branch.name, branch.id);
    Logger.log(`Branch created: ${branch.name}`);
  }

  return { groupId: group.id, branchIdByName };
}

async function seed() {
  assertDemoSeedAllowed();
  const app = await NestFactory.createApplicationContext(AppModule);
  const usersService = app.get(UsersService);
  const employeesService = app.get(EmployeesService);
  const workPermitsService = app.get(WorkPermitsService);
  const teamMembersService = app.get(TeamMembersService);
  const companyLocationsService = app.get(CompanyLocationsService);
  const emergencyContactsService = app.get(EmergencyContactsService);
  const checklistItemsService = app.get(ChecklistItemsService);
  const companyGroupsService = app.get(CompanyGroupsService);
  const branchesService = app.get(BranchesService);

  const { groupId, branchIdByName } = await seedTenancy(usersService, companyGroupsService, branchesService);

  for (const data of SEED_USERS) {
    const existing = await usersService.findByEmail(data.email);
    if (existing) {
      if (data.role !== 'platform-admin' && !existing.companyGroupId) {
        await usersService.update(existing.id, { companyGroupId: groupId });
        Logger.log(`User backfilled with company group: ${data.email}`);
      } else {
        Logger.log(`User already exists, skipping: ${data.email}`);
      }
      continue;
    }
    const companyGroupId = data.role === 'platform-admin' ? undefined : groupId;
    await usersService.create({ ...data, companyGroupId });
    Logger.log(`User created: ${data.email}`);
  }

  const existingEmployees = await employeesService.findAll({
    role: 'platform-admin',
    companyGroupId: null,
    branchId: null,
  });
  for (const data of SEED_EMPLOYEES) {
    const existing = existingEmployees.find((employee) => employee.name === data.name);
    if (existing) {
      if (!existing.companyGroupId) {
        await employeesService.backfillTenancy(existing.id, { companyGroupId: groupId, branchId: null });
        Logger.log(`Employee backfilled with company group: ${data.name} (id/qrCode: ${existing.id})`);
      } else {
        Logger.log(`Employee already exists, skipping: ${data.name} (id/qrCode: ${existing.id})`);
      }
      continue;
    }
    const employee = await employeesService.create({ ...data, companyGroupId: groupId });
    Logger.log(
      `Employee created: ${data.name} (canAccessRiskAreas=${data.canAccessRiskAreas}, canPerformCorrectiveService=${data.canPerformCorrectiveService}, id/qrCode: ${employee.id})`,
    );
  }

  for (const data of SEED_WORK_PERMITS) {
    const existing = await workPermitsService.findById(data.id);
    if (existing) {
      if (!existing.companyGroupId) {
        await workPermitsService.backfillTenancy(existing.id, {
          companyGroupId: groupId,
          branchId: branchIdByName.get(data.unit) ?? null,
        });
        Logger.log(`Work permit backfilled with tenant: ${data.id}`);
      } else {
        Logger.log(`Work permit already exists, skipping: ${data.id}`);
      }
      continue;
    }
    await workPermitsService.create({
      ...data,
      companyGroupId: groupId,
      branchId: branchIdByName.get(data.unit) ?? null,
    });
    Logger.log(`Work permit created: ${data.id}`);
  }

  for (const data of SEED_TEAM_MEMBERS) {
    const groupScope = { role: 'admin', companyGroupId: groupId, branchId: null };
    const existing = await teamMembersService.findByRegistration(data.registration, groupScope);
    if (existing) {
      Logger.log(`Team member already exists, skipping: ${data.name} (mat. ${data.registration})`);
      continue;
    }
    // Registro antigo, de antes da multi-tenancy (sem grupo): adota-o em vez
    // de criar um duplicado.
    const orphan = await teamMembersService.findByRegistration(data.registration);
    if (orphan && !orphan.companyGroupId) {
      await teamMembersService.backfillTenancy(orphan.id, {
        companyGroupId: groupId,
        branchId: branchIdByName.get(data.unit) ?? null,
      });
      Logger.log(`Team member backfilled with tenant: ${data.name} (mat. ${data.registration})`);
      continue;
    }
    await teamMembersService.create({
      ...data,
      documents: Object.fromEntries(
        Object.entries(data.documents).filter((entry): entry is [string, string] => entry[1] !== undefined),
      ),
      companyGroupId: groupId,
      branchId: branchIdByName.get(data.unit) ?? null,
    });
    Logger.log(`Team member created: ${data.name} (mat. ${data.registration})`);
  }

  // O gestor de demonstração é ligado a um cadastro com capacitação de
  // supervisor: sem isso ninguém libera PET de espaço confinado.
  const supervisorScope = { role: 'admin', companyGroupId: groupId, branchId: null };
  const supervisor = await teamMembersService.findByRegistration(SUPERVISOR_REGISTRATION, supervisorScope);
  const gestor = await usersService.findByEmail('gestor@petsystem.local');
  if (supervisor && gestor && !gestor.teamMemberRegistration) {
    if (!supervisor.documents?.['NR-33 Supervisor']) {
      await teamMembersService.update(
        supervisor.registration,
        { documents: { ...supervisor.documents, 'NR-33 Supervisor': '2027-06-11' } },
        supervisorScope,
      );
    }
    await usersService.update(gestor.id, { teamMemberRegistration: supervisor.registration });
    Logger.log(`User linked to supervisor record: ${gestor.email} (mat. ${supervisor.registration})`);
  }

  // Empresas e equipes dos funcionários saem do texto "Empresa · Equipe" do
  // seed (mesma migração que roda na subida da API).
  await app.get(RegistryBackfillService).run();

  const existingLocations = await companyLocationsService.findAll({
    role: 'platform-admin',
    companyGroupId: null,
    branchId: null,
  });
  for (const data of SEED_COMPANY_LOCATIONS) {
    const existing = existingLocations.find((location) => location.name === data.name);
    if (existing) {
      Logger.log(`Company location already exists, skipping: ${data.name}`);
      continue;
    }
    await companyLocationsService.create({
      ...data,
      companyGroupId: groupId,
      branchId: branchIdByName.get(data.unit) ?? null,
    });
    Logger.log(`Company location created: ${data.name}`);
  }

  const existingContacts = await emergencyContactsService.findAll({
    role: 'platform-admin',
    companyGroupId: null,
    branchId: null,
  });
  for (const data of SEED_EMERGENCY_CONTACTS) {
    const existing = existingContacts.find((contact) => contact.name === data.name);
    if (existing) {
      Logger.log(`Emergency contact already exists, skipping: ${data.name}`);
      continue;
    }
    await emergencyContactsService.create({ ...data, companyGroupId: groupId });
    Logger.log(`Emergency contact created: ${data.name}`);
  }

  const existingChecklistItems = await checklistItemsService.findAll({
    role: 'platform-admin',
    companyGroupId: null,
    branchId: null,
  });
  for (const data of SEED_CHECKLIST_ITEMS) {
    const existing = existingChecklistItems.find((item) => item.label === data.label);
    if (existing) {
      Logger.log(`Checklist item already exists, skipping: ${data.label}`);
      continue;
    }
    await checklistItemsService.create({ ...data, companyGroupId: groupId });
    Logger.log(`Checklist item created: ${data.label}`);
  }

  await app.close();
}

seed().catch((err) => {
  Logger.error('Failed to seed test data', err);
  process.exit(1);
});
