import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { CompaniesService } from '../companies/companies.service';
import { WorkTeamsService } from '../companies/work-teams.service';
import { BranchesService } from '../tenancy/branches.service';
import { TeamMember } from './entities/team-member.entity';
import { ITeamMemberRepository } from './repositories/team-member-repository.interface';
import { TeamMembersService } from './team-members.service';

const GROUP_ID = 'gggggggg-gggg-gggg-gggg-gggggggggggg';

function teamMember(overrides: Partial<TeamMember>): TeamMember {
  return {
    id: 'member-id-1',
    registration: '04812',
    name: 'Jonas R. Kirchner',
    role: 'Mecânico industrial',
    company: 'Exemplo · Manutenção',
    companyId: null,
    teamId: null,
    unit: 'Matelândia',
    companyGroupId: GROUP_ID,
    branchId: null,
    isThirdParty: false,
    documents: { ASO: '2027-03-14' },
    phone: null,
    pinHash: null,
    pinSetAt: null,
    pinSetBy: null,
    pinSetMethod: null,
    pinSetReason: null,
    createdAt: new Date(),
    ...overrides,
  };
}

const AUDIT = { userId: 'user-1', method: 'codigo' as const };

describe('TeamMembersService', () => {
  let service: TeamMembersService;
  let repository: jest.Mocked<ITeamMemberRepository>;
  let branchesService: jest.Mocked<BranchesService>;
  let companiesService: jest.Mocked<CompaniesService>;
  let workTeamsService: jest.Mocked<WorkTeamsService>;

  beforeEach(() => {
    repository = {
      findAll: jest.fn(),
      findByRegistration: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };
    branchesService = {
      findByCompanyGroupAndName: jest.fn().mockResolvedValue(null),
      findByCompanyGroup: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<BranchesService>;
    companiesService = { findById: jest.fn().mockResolvedValue(null) } as unknown as jest.Mocked<CompaniesService>;
    workTeamsService = { findById: jest.fn().mockResolvedValue(null) } as unknown as jest.Mocked<WorkTeamsService>;
    service = new TeamMembersService(repository, branchesService, companiesService, workTeamsService);
  });

  describe('vínculo com empresa e equipe', () => {
    const base = { registration: '1', name: 'N', role: 'R', unit: 'Matelândia', documents: {} };
    const company = { id: 'c1', companyGroupId: GROUP_ID, name: 'Alfa', isThirdParty: true };

    beforeEach(() => {
      repository.findByRegistration.mockResolvedValue(null);
      repository.create.mockImplementation(async (d) => teamMember(d as Partial<TeamMember>));
    });

    it('create: o nome e o "terceiro" vêm da empresa cadastrada', async () => {
      companiesService.findById.mockResolvedValue(company as never);
      workTeamsService.findById.mockResolvedValue({ id: 't1', companyId: 'c1', companyGroupId: GROUP_ID, name: 'Terceirizados' } as never);

      await service.create({ ...base, companyId: 'c1', teamId: 't1' }, { role: 'admin', companyGroupId: GROUP_ID, branchId: null });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: 'c1', teamId: 't1', company: 'Alfa', isThirdParty: true }),
      );
    });

    it('create: recusa empresa de outro grupo', async () => {
      companiesService.findById.mockResolvedValue({ ...company, companyGroupId: 'outro' } as never);
      await expect(
        service.create({ ...base, companyId: 'c1' }, { role: 'admin', companyGroupId: GROUP_ID, branchId: null }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('create: recusa equipe que não é da empresa escolhida', async () => {
      companiesService.findById.mockResolvedValue(company as never);
      workTeamsService.findById.mockResolvedValue({ id: 't9', companyId: 'outra', companyGroupId: GROUP_ID, name: 'X' } as never);
      await expect(
        service.create({ ...base, companyId: 'c1', teamId: 't9' }, { role: 'admin', companyGroupId: GROUP_ID, branchId: null }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('create: exige empresa (cadastrada ou o texto antigo)', async () => {
      await expect(
        service.create({ ...base }, { role: 'admin', companyGroupId: GROUP_ID, branchId: null }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('update: trocar de empresa solta a equipe antiga', async () => {
      repository.findByRegistration.mockResolvedValue(teamMember({ companyId: 'c0', teamId: 't0' }));
      repository.update.mockResolvedValue(teamMember({}));
      companiesService.findById.mockResolvedValue(company as never);

      await service.update('04812', { companyId: 'c1' }, { role: 'admin', companyGroupId: GROUP_ID, branchId: null });

      expect(repository.update).toHaveBeenCalledWith(
        'member-id-1',
        expect.objectContaining({ companyId: 'c1', teamId: null, company: 'Alfa' }),
      );
    });
  });

  describe('create', () => {
    it('throws ConflictException when the registration already exists', async () => {
      repository.findByRegistration.mockResolvedValue(teamMember({}));

      await expect(
        service.create({
          registration: '04812',
          name: 'Outro Nome',
          role: 'Mecânico',
          company: 'Exemplo',
          unit: 'Matelândia',
          documents: {},
          companyGroupId: GROUP_ID,
        }),
      ).rejects.toThrow(ConflictException);
      expect(repository.create).not.toHaveBeenCalled();
      // A matrícula só precisa ser única dentro do grupo.
      expect(repository.findByRegistration).toHaveBeenCalledWith('04812', GROUP_ID);
    });

    it('lets two different company groups use the same registration number', async () => {
      repository.findByRegistration.mockResolvedValue(null);
      repository.create.mockResolvedValue(teamMember({ companyGroupId: 'other-group' }));

      await service.create(
        { registration: '04812', name: 'Fulano', role: 'Mecânico', company: 'X', unit: 'U', documents: {} },
        { role: 'gestor', companyGroupId: 'other-group', branchId: null },
      );

      expect(repository.findByRegistration).toHaveBeenCalledWith('04812', 'other-group');
      expect(repository.create).toHaveBeenCalled();
    });

    it('creates the team member when the registration is free', async () => {
      repository.findByRegistration.mockResolvedValue(null);
      const created = teamMember({});
      repository.create.mockResolvedValue(created);

      const result = await service.create(
        {
          registration: '04812',
          name: 'Jonas R. Kirchner',
          role: 'Mecânico industrial',
          company: 'Exemplo · Manutenção',
          unit: 'Matelândia',
          documents: { ASO: '2027-03-14' },
        },
        { role: 'gestor', companyGroupId: GROUP_ID, branchId: null },
      );

      expect(result).toBe(created);
    });

    it('rejects when no company group can be determined at all', async () => {
      repository.findByRegistration.mockResolvedValue(null);

      await expect(
        service.create({
          registration: '04812',
          name: 'Jonas R. Kirchner',
          role: 'Mecânico industrial',
          company: 'Exemplo · Manutenção',
          unit: 'Matelândia',
          documents: {},
        }),
      ).rejects.toThrow(BadRequestException);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('resolves branchId by matching unit against the caller company group branches', async () => {
      repository.findByRegistration.mockResolvedValue(null);
      repository.create.mockResolvedValue(teamMember({}));
      branchesService.findByCompanyGroupAndName.mockResolvedValue({
        id: 'branch-1',
        companyGroupId: GROUP_ID,
        name: 'Matelândia',
        createdAt: new Date(),
      });

      await service.create(
        {
          registration: '04812',
          name: 'Jonas R. Kirchner',
          role: 'Mecânico industrial',
          company: 'Exemplo · Manutenção',
          unit: 'Matelândia',
          documents: {},
        },
        { role: 'gestor', companyGroupId: GROUP_ID, branchId: null },
      );

      expect(branchesService.findByCompanyGroupAndName).toHaveBeenCalledWith(GROUP_ID, 'Matelândia');
      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ companyGroupId: GROUP_ID, branchId: 'branch-1' }),
      );
    });

    it('leaves branchId null when no branch in the group matches the unit name', async () => {
      repository.findByRegistration.mockResolvedValue(null);
      repository.create.mockResolvedValue(teamMember({}));
      branchesService.findByCompanyGroupAndName.mockResolvedValue(null);

      await service.create(
        {
          registration: '04812',
          name: 'Jonas R. Kirchner',
          role: 'Mecânico industrial',
          company: 'Exemplo · Manutenção',
          unit: 'Unidade Inexistente',
          documents: {},
        },
        { role: 'gestor', companyGroupId: GROUP_ID, branchId: null },
      );

      expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({ branchId: null }));
    });

    it('respects an explicit companyGroupId/branchId instead of the scope (used by the seed migration)', async () => {
      repository.findByRegistration.mockResolvedValue(null);
      repository.create.mockResolvedValue(teamMember({}));

      await service.create({
        registration: '04812',
        name: 'Jonas R. Kirchner',
        role: 'Mecânico industrial',
        company: 'Exemplo · Manutenção',
        unit: 'Matelândia',
        documents: {},
        companyGroupId: 'explicit-group',
        branchId: 'explicit-branch',
      });

      expect(branchesService.findByCompanyGroupAndName).not.toHaveBeenCalled();
      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ companyGroupId: 'explicit-group', branchId: 'explicit-branch' }),
      );
    });
  });

  describe('update — tenant isolation', () => {
    it('rejects editing a team member from a different tenant, as if it did not exist', async () => {
      repository.findByRegistration.mockResolvedValue(
        teamMember({ companyGroupId: 'other-group' }),
      );

      await expect(
        service.update(
          '04812',
          { role: 'Hackeado' },
          { role: 'gestor', companyGroupId: GROUP_ID, branchId: null },
        ),
      ).rejects.toThrow(NotFoundException);
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('a branch-restricted caller cannot edit a member from a sibling branch in the same group', async () => {
      repository.findByRegistration.mockResolvedValue(
        teamMember({ companyGroupId: GROUP_ID, branchId: 'b2' }),
      );

      await expect(
        service.update(
          '04812',
          { role: 'Hackeado' },
          { role: 'gestor', companyGroupId: GROUP_ID, branchId: 'b1' },
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('lets platform-admin edit a team member from any tenant', async () => {
      repository.findByRegistration.mockResolvedValue(
        teamMember({ companyGroupId: 'other-group' }),
      );
      repository.update.mockResolvedValue(teamMember({ companyGroupId: 'other-group' }));

      await expect(
        service.update(
          '04812',
          { role: 'Ok' },
          { role: 'platform-admin', companyGroupId: null, branchId: null },
        ),
      ).resolves.toBeDefined();
    });
  });

  describe('setPin', () => {
    it('hashes the PIN with bcrypt and stores it via update', async () => {
      repository.findByRegistration.mockResolvedValue(teamMember({}));
      repository.update.mockResolvedValue(teamMember({}));

      await service.setPin('04812', '1234', AUDIT, { role: 'gestor', companyGroupId: GROUP_ID, branchId: null });

      expect(repository.update).toHaveBeenCalledTimes(1);
      const [id, data] = repository.update.mock.calls[0];
      expect(id).toBe('member-id-1');
      expect(data.pinHash).toBeDefined();
      expect(data.pinHash).not.toBe('1234');
      await expect(bcrypt.compare('1234', data.pinHash as string)).resolves.toBe(true);
    });

    it('rejects setting a PIN for a team member from a different tenant, as if it did not exist', async () => {
      repository.findByRegistration.mockResolvedValue(teamMember({ companyGroupId: 'other-group' }));

      await expect(
        service.setPin('04812', '1234', AUDIT, { role: 'gestor', companyGroupId: GROUP_ID, branchId: null }),
      ).rejects.toThrow(NotFoundException);
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the registration does not exist', async () => {
      repository.findByRegistration.mockResolvedValue(null);

      await expect(
        service.setPin('nope', '1234', AUDIT, { role: 'gestor', companyGroupId: GROUP_ID, branchId: null }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('delete — tenant isolation', () => {
    it('rejects deleting a team member from a different tenant, as if it did not exist', async () => {
      repository.findByRegistration.mockResolvedValue(
        teamMember({ companyGroupId: 'other-group' }),
      );

      await expect(
        service.delete('04812', { role: 'gestor', companyGroupId: GROUP_ID, branchId: null }),
      ).rejects.toThrow(NotFoundException);
      expect(repository.delete).not.toHaveBeenCalled();
    });
  });

  describe('findAll (tenant scoping)', () => {
    it('returns every member when there is no scope', async () => {
      const members = [teamMember({ registration: '1' }), teamMember({ registration: '2' })];
      repository.findAll.mockResolvedValue(members);

      await expect(service.findAll()).resolves.toEqual(members);
    });

    it('returns every member for platform-admin, regardless of tenant', async () => {
      const members = [
        teamMember({ registration: '1', companyGroupId: GROUP_ID }),
        teamMember({ registration: '2', companyGroupId: 'other-group' }),
      ];
      repository.findAll.mockResolvedValue(members);

      await expect(
        service.findAll({ role: 'platform-admin', companyGroupId: null, branchId: null }),
      ).resolves.toEqual(members);
    });

    it('restricts a branch-scoped caller to only their own branch', async () => {
      const members = [
        teamMember({ registration: '1', branchId: 'b1' }),
        teamMember({ registration: '2', branchId: 'b2' }),
      ];
      repository.findAll.mockResolvedValue(members);

      const result = await service.findAll({ role: 'tecnico', companyGroupId: GROUP_ID, branchId: 'b1' });

      expect(result.map((m: TeamMember) => m.registration)).toEqual(['1']);
    });

    it('restricts a group-wide caller to members of their own company group, regardless of branch', async () => {
      const members = [
        teamMember({ registration: '1', companyGroupId: GROUP_ID, branchId: 'b1' }),
        teamMember({ registration: '2', companyGroupId: GROUP_ID, branchId: null }),
        teamMember({ registration: '3', companyGroupId: 'other-group', branchId: null }),
      ];
      repository.findAll.mockResolvedValue(members);

      const result = await service.findAll({ role: 'gestor', companyGroupId: GROUP_ID, branchId: null });

      expect(result.map((m: TeamMember) => m.registration)).toEqual(['1', '2']);
    });
  });
});
