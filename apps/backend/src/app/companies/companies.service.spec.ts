import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CompaniesService } from './companies.service';
import { WorkTeamsService } from './work-teams.service';

const GROUP = 'g-1';
const admin = { role: 'admin', companyGroupId: GROUP, branchId: null };

function repoMock<T extends object>(initial: T[] = []) {
  const rows = [...initial];
  const qb = (rowsRef: T[]) => {
    const filters: Record<string, string> = {};
    const builder = {
      where: (_: string, p: Record<string, string>) => Object.assign(filters, p) && builder,
      andWhere: (_: string, p: Record<string, string>) => Object.assign(filters, p) && builder,
      getOne: async () =>
        (rowsRef as unknown as Record<string, string>[]).find((r) =>
          Object.entries(filters).every(([k, v]) =>
            k === 'name' ? r['name'].toLowerCase() === v.toLowerCase() : r[k] === v,
          ),
        ) ?? null,
    };
    return builder;
  };
  return {
    rows,
    find: jest.fn(async () => rows),
    findOneBy: jest.fn(async (w: Record<string, string>) =>
      (rows as unknown as Record<string, string>[]).find((r) => r['id'] === w['id']) ?? null,
    ),
    countBy: jest.fn(async () => 0),
    create: jest.fn((d: T) => d),
    save: jest.fn(async (d: T) => ({ id: 'new', ...d })),
    update: jest.fn(async () => undefined),
    delete: jest.fn(async () => undefined),
    createQueryBuilder: jest.fn(() => qb(rows)),
  };
}

describe('CompaniesService', () => {
  function build() {
    const companies = repoMock<Record<string, unknown>>();
    const teams = repoMock<Record<string, unknown>>();
    const members = repoMock<Record<string, unknown>>();
    const service = new CompaniesService(companies as never, teams as never, members as never);
    return { service, companies, teams, members };
  }

  it('cria a empresa no grupo da sessão, com o nome normalizado', async () => {
    const { service, companies } = build();
    await service.create({ name: '  Cooperativa   Exemplo ' }, admin);
    expect(companies.create).toHaveBeenCalledWith(
      expect.objectContaining({ companyGroupId: GROUP, name: 'Cooperativa Exemplo', isThirdParty: false }),
    );
  });

  it('recusa nome repetido (sem diferenciar maiúsculas) no mesmo grupo', async () => {
    const { service, companies } = build();
    companies.rows.push({ id: 'c1', companyGroupId: GROUP, name: 'Alfa', isThirdParty: true });
    await expect(service.create({ name: 'alfa' }, admin)).rejects.toBeInstanceOf(ConflictException);
  });

  it('não encontra empresa de outro grupo', async () => {
    const { service, companies } = build();
    companies.rows.push({ id: 'c1', companyGroupId: 'outro', name: 'X', isThirdParty: false });
    await expect(service.update('c1', { name: 'Y' }, admin)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('renomear a empresa propaga nome e "terceiro" aos funcionários', async () => {
    const { service, companies, members } = build();
    companies.rows.push({ id: 'c1', companyGroupId: GROUP, name: 'Alfa', isThirdParty: false });
    await service.update('c1', { name: 'Alfa Ltda', isThirdParty: true }, admin);
    expect(members.update).toHaveBeenCalledWith({ companyId: 'c1' }, { company: 'Alfa Ltda', isThirdParty: true });
  });

  it('não exclui empresa com equipes ou funcionários', async () => {
    const { service, companies, teams, members } = build();
    companies.rows.push({ id: 'c1', companyGroupId: GROUP, name: 'Alfa', isThirdParty: false });
    teams.countBy.mockResolvedValueOnce(2);
    await expect(service.delete('c1', admin)).rejects.toBeInstanceOf(ConflictException);
    members.countBy.mockResolvedValueOnce(3);
    await expect(service.delete('c1', admin)).rejects.toBeInstanceOf(ConflictException);
    expect(companies.delete).not.toHaveBeenCalled();
  });

  it('exclui empresa sem vínculos', async () => {
    const { service, companies } = build();
    companies.rows.push({ id: 'c1', companyGroupId: GROUP, name: 'Alfa', isThirdParty: false });
    await service.delete('c1', admin);
    expect(companies.delete).toHaveBeenCalledWith({ id: 'c1' });
  });
});

describe('WorkTeamsService', () => {
  function build() {
    const teams = repoMock<Record<string, unknown>>();
    const members = repoMock<Record<string, unknown>>();
    const companiesService = { findById: jest.fn() };
    const service = new WorkTeamsService(teams as never, members as never, companiesService as never);
    return { service, teams, members, companiesService };
  }

  it('cria equipe dentro de uma empresa do grupo', async () => {
    const { service, teams, companiesService } = build();
    companiesService.findById.mockResolvedValue({ id: 'c1', companyGroupId: GROUP });
    await service.create({ companyId: 'c1', name: 'Manutenção' }, admin);
    expect(teams.create).toHaveBeenCalledWith({ companyGroupId: GROUP, companyId: 'c1', name: 'Manutenção' });
  });

  it('recusa criar equipe em empresa inexistente ou de outro grupo', async () => {
    const { service, companiesService } = build();
    companiesService.findById.mockResolvedValue(null);
    await expect(service.create({ companyId: 'x', name: 'A' }, admin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('recusa nome de equipe repetido na mesma empresa', async () => {
    const { service, teams, companiesService } = build();
    companiesService.findById.mockResolvedValue({ id: 'c1', companyGroupId: GROUP });
    teams.rows.push({ id: 't1', companyId: 'c1', companyGroupId: GROUP, name: 'Manutenção' });
    await expect(service.create({ companyId: 'c1', name: 'manutenção' }, admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('não exclui equipe com funcionários vinculados', async () => {
    const { service, teams, members } = build();
    teams.rows.push({ id: 't1', companyId: 'c1', companyGroupId: GROUP, name: 'A' });
    members.countBy.mockResolvedValueOnce(1);
    await expect(service.delete('t1', admin)).rejects.toBeInstanceOf(ConflictException);
    expect(teams.delete).not.toHaveBeenCalled();
  });
});
