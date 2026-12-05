import { BadRequestException, ConflictException, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import sharp from 'sharp';
import { EntityManager } from 'typeorm';
import { ChecklistItemsService } from '../checklist-items/checklist-items.service';
import { TeamMembersService } from '../team-members/team-members.service';
import { BranchesService } from '../tenancy/branches.service';
import { WorkPermitSignature } from '../work-permit-signatures/entities/work-permit-signature.entity';
import { WorkPermitSignaturesService } from '../work-permit-signatures/work-permit-signatures.service';
import { requiredChecklistKeys } from './emission-rules';
import { WorkPermit } from './entities/work-permit.entity';
import { UsersService } from '../users/users.service';
import { HAZARD_CATALOG } from './hazards';
import { IWorkPermitRepository } from './repositories/work-permit-repository.interface';
import { type IEvacuationAlertRepository } from '../evacuation/repositories/evacuation-alert-repository.interface';
import { WorkPermitsService } from './work-permits.service';

function signature(overrides: Partial<WorkPermitSignature> = {}): WorkPermitSignature {
  return {
    id: 'sig-1',
    workPermitId: null,
    draftId: 'draft-1',
    petRole: 'emitente',
    lifecycleEvent: 'abertura',
    signerType: 'user',
    signerUserId: 'u1',
    signerTeamMemberRegistration: null,
    signerName: 'Beatriz M. Exemplo',
    method: 'biometria',
    contentHash: 'hash',
    contentSnapshot: {},
    webauthnCredentialId: 'cred-1',
    ip: null,
    userAgent: null,
    geolocation: null,
    companyGroupId: 'gggggggg-gggg-gggg-gggg-gggggggggggg',
    branchId: null,
    signedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

const GROUP_ID = 'gggggggg-gggg-gggg-gggg-gggggggggggg';

const FIT = { ASO: '2999-01-01', 'NR-33': '2999-01-01' };
const MEMBERS: Record<string, Record<string, string>> = {
  '1': FIT,
  '2': FIT,
  '3': { ASO: '2999-01-01' },
};
const team = (...list: [string, 'equipe' | 'vigia' | 'resgate'][]) =>
  list.map(([registration, petRole]) => ({ name: `Pessoa ${registration}`, registration, role: 'Operador', petRole }));
const hazards = (...areas: string[]) => areas.map((area) => HAZARD_CATALOG[area][0]);
const fullChecklist = (areas: string[], custom: string[] = []) =>
  Object.fromEntries(requiredChecklistKeys(areas, custom).map((k) => [k, 'sim' as const]));

function workPermit(overrides: Partial<WorkPermit>): WorkPermit {
  return {
    id: 'PET-2026-0419',
    areas: ['confinado'],
    location: 'Silo de milho 04',
    unit: 'Matelândia',
    companyGroupId: GROUP_ID,
    branchId: null,
    teamSize: 3,
    date: '2026-09-05',
    start: '09:42',
    end: '',
    timeLabel: '09:42',
    technician: 'Beatriz M. Exemplo',
    status: 'aberta',
    coordinates: '',
    alarm: false,
    createdAt: new Date(),
    ...overrides,
  };
}

describe('WorkPermitsService', () => {
  let service: WorkPermitsService;
  let repository: jest.Mocked<IWorkPermitRepository>;
  let branchesService: jest.Mocked<BranchesService>;
  let workPermitSignaturesService: jest.Mocked<
    Pick<
      WorkPermitSignaturesService,
      'requireDraftSignatures' | 'linkDraftToWorkPermit' | 'requireClosingSignatures'
    >
  >;

  let customItems: { id: string; companyGroupId: string; riskAreaId: string }[];
  let supervisorDate: string | null;
  let linkedRegistration: string | null;

  let ownAlarm: { triggeredAt: Date } | null;
  let generalAlarm: { triggeredAt: Date; workPermitId: null; companyGroupId: string; branchId: null; resolvedAt: null } | null;

  beforeEach(() => {
    ownAlarm = null;
    generalAlarm = null;
    customItems = [];
    supervisorDate = '2999-01-01';
    linkedRegistration = 'SUP';
    repository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      close: jest.fn(),
      addReading: jest.fn(),
      savePhoto: jest.fn(),
      findPhoto: jest.fn(),
      updateTenancy: jest.fn(),
      setWatchTokenHash: jest.fn(),
      findByWatchTokenHash: jest.fn(),
    };
    branchesService = {
      findByCompanyGroupAndName: jest.fn().mockResolvedValue(null),
      findByCompanyGroup: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<BranchesService>;
    workPermitSignaturesService = {
      requireDraftSignatures: jest.fn(),
      linkDraftToWorkPermit: jest.fn(),
      requireClosingSignatures: jest.fn(),
    };
    service = new WorkPermitsService(
      repository,
      branchesService,
      workPermitSignaturesService as unknown as WorkPermitSignaturesService,
      {
        findByRegistration: jest.fn(async (registration: string) =>
          registration === 'SUP'
            ? {
                name: 'Beatriz M. Exemplo',
                companyGroupId: GROUP_ID,
                documents: supervisorDate ? { 'NR-33 Supervisor': supervisorDate } : {},
              }
            : MEMBERS[registration]
            ? { name: `Pessoa ${registration}`, companyGroupId: GROUP_ID, documents: MEMBERS[registration] }
            : null,
        ),
      } as unknown as TeamMembersService,
      { findAll: jest.fn(async () => customItems) } as unknown as ChecklistItemsService,
      {
        findById: jest.fn(async () => ({ id: 'u1', teamMemberRegistration: linkedRegistration })),
      } as unknown as UsersService,
      {
        findUnresolvedByWorkPermit: jest.fn(async () => (ownAlarm ? [ownAlarm] : [])),
        findUnresolved: jest.fn(async () => (generalAlarm ? [generalAlarm] : [])),
      } as unknown as IEvacuationAlertRepository,
    );
  });

  describe('create', () => {
    it('delegates creation to the repository', async () => {
      const created = workPermit({});
      repository.create.mockResolvedValue(created);

      const result = await service.create(
        {
          areas: ['confinado'],
          location: 'Silo de milho 04',
          unit: 'Matelândia',
          teamSize: 3,
          date: '2026-09-05',
          start: '09:42',
          technician: 'Beatriz M. Exemplo',
        },
        { role: 'gestor', companyGroupId: GROUP_ID, branchId: null },
      );

      expect(result).toBe(created);
      expect(repository.create).toHaveBeenCalled();
    });

    it('rejects when no company group can be determined at all', async () => {
      await expect(
        service.create({
          areas: ['confinado'],
          location: 'Silo de milho 04',
          unit: 'Matelândia',
          teamSize: 3,
          date: '2026-09-05',
          start: '09:42',
          technician: 'Beatriz M. Exemplo',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('resolves branchId by matching unit against the caller company group branches', async () => {
      repository.create.mockResolvedValue(workPermit({}));
      branchesService.findByCompanyGroupAndName.mockResolvedValue({
        id: 'branch-1',
        companyGroupId: GROUP_ID,
        name: 'Matelândia',
        createdAt: new Date(),
      });

      await service.create(
        {
          areas: ['confinado'],
          location: 'Silo de milho 04',
          unit: 'Matelândia',
          teamSize: 3,
          date: '2026-09-05',
          start: '09:42',
          technician: 'Beatriz M. Exemplo',
        },
        { role: 'tecnico', companyGroupId: GROUP_ID, branchId: null },
      );

      expect(branchesService.findByCompanyGroupAndName).toHaveBeenCalledWith(GROUP_ID, 'Matelândia');
      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ companyGroupId: GROUP_ID, branchId: 'branch-1' }),
      );
    });

    it('respects an explicit companyGroupId/branchId (used by the seed migration) instead of re-resolving it', async () => {
      repository.create.mockResolvedValue(workPermit({}));

      await service.create({
        areas: ['confinado'],
        location: 'Silo de milho 04',
        unit: 'Matelândia',
        teamSize: 3,
        date: '2026-09-05',
        start: '09:42',
        technician: 'Beatriz M. Exemplo',
        companyGroupId: 'explicit-group',
        branchId: 'explicit-branch',
      });

      expect(branchesService.findByCompanyGroupAndName).not.toHaveBeenCalled();
      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ companyGroupId: 'explicit-group', branchId: 'explicit-branch' }),
      );
    });
  });

  describe('create — with draftId (real signatures)', () => {
    const scope = { role: 'tecnico', companyGroupId: GROUP_ID, branchId: null };
    const basePayload = {
      areas: ['confinado'],
      location: 'Silo de milho 04',
      unit: 'Matelândia',
      teamSize: 1,
      date: '2026-09-05',
      start: '09:42',
      draftId: 'draft-1',
      gas: { o2: 20.9, co: 0, h2s: 0, lel: 0 },
      team: team(['1', 'equipe'], ['2', 'vigia']),
      checklist: fullChecklist(['confinado']),
      hazards: hazards('confinado'),
    };
    const signed = (name = 'Beatriz M. Exemplo') => [
      signature({ petRole: 'emitente', signerName: name }),
      signature({ petRole: 'executante', signerName: 'Pessoa 1', signerTeamMemberRegistration: '1' }),
      signature({ petRole: 'vigia', signerName: 'Pessoa 2', signerTeamMemberRegistration: '2' }),
    ];

    it('fase 4: o vigia que assina precisa ser o vigia desta PET', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue([
        ...signed().slice(0, 2),
        signature({ petRole: 'vigia', signerName: 'Pessoa 1', signerTeamMemberRegistration: '1' }),
      ]);

      await expect(service.create(basePayload, scope)).rejects.toThrow(/vigia desta PET/);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('fase 4: sem vínculo ou com capacitação de supervisor vencida não libera espaço confinado', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue(signed());
      linkedRegistration = null;
      await expect(service.create(basePayload, scope)).rejects.toThrow(/ligue o usuário/);
      linkedRegistration = 'SUP';
      supervisorDate = '2000-01-01';
      await expect(service.create(basePayload, scope)).rejects.toThrow(/NR-33 Supervisor" vencido/);
      supervisorDate = null;
      await expect(service.create(basePayload, scope)).rejects.toThrow(/não cadastrado/);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('fase 4: exige os perigos de cada área, com o texto do catálogo', async () => {
      await expect(service.create({ ...basePayload, hazards: [] }, scope)).rejects.toThrow(/perigos/);
      await expect(
        service.create({ ...basePayload, hazards: [{ ...hazards('confinado')[0], control: 'nada' }] }, scope),
      ).rejects.toThrow(BadRequestException);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('fase 4: oxigênio longe de 20,9% pede a causa', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue(signed());
      repository.create.mockResolvedValue(workPermit({}));
      const gas = { o2: 20.2, co: 0, h2s: 0, lel: 0 };

      await expect(service.create({ ...basePayload, gas }, scope)).rejects.toThrow(/causa/);
      await service.create({ ...basePayload, gas, o2Cause: 'Ventilação com ar ambiente úmido' }, scope);

      expect(repository.create).toHaveBeenCalledTimes(1);
    });

    it('derives technician from the emitente signature, ignoring any technician in the body', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue(signed());
      repository.create.mockResolvedValue(workPermit({}));

      await service.create({ ...basePayload, technician: 'Nome Forjado' }, scope);

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ technician: 'Beatriz M. Exemplo' }),
        expect.any(Function),
      );
    });

    it('links the draft to the new permit inside the transaction that creates it', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue(signed());
      const created = workPermit({ id: 'PET-2026-0777' });
      const manager = {} as EntityManager;
      repository.create.mockImplementation(async (_data, afterInsert) => {
        await afterInsert?.(created, manager);
        return created;
      });

      await service.create(basePayload, scope);

      expect(workPermitSignaturesService.linkDraftToWorkPermit).toHaveBeenCalledWith(
        'draft-1',
        'PET-2026-0777',
        scope.companyGroupId,
        manager,
      );
    });

    it('answers 409 when another request already used the same draft', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue(signed());
      repository.create.mockRejectedValue({
        driverError: { code: '23505', constraint: 'UQ_work_permits_draft_id' },
      });

      await expect(service.create(basePayload, scope)).rejects.toThrow(ConflictException);
    });

    it('does not disguise other database errors as a reused draft', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue(signed());
      const failure = { driverError: { code: '23505', constraint: 'outro_indice' } };
      repository.create.mockRejectedValue(failure);

      await expect(service.create(basePayload, scope)).rejects.toBe(failure);
    });

    it('propagates rejection when a required signature is missing', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockRejectedValue(
        new BadRequestException('Falta a assinatura de executante responsável para emitir esta PET'),
      );

      await expect(service.create(basePayload, scope)).rejects.toThrow(BadRequestException);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('propagates rejection when the signed content no longer matches (409)', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockRejectedValue(
        new ConflictException('O conteúdo da PET mudou depois de assinado'),
      );

      await expect(service.create(basePayload, scope)).rejects.toThrow(ConflictException);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('refuses to issue when the atmosphere is out of the safe limits, before asking for signatures', async () => {
      await expect(
        service.create({ ...basePayload, gas: { o2: 17, co: 0, h2s: 0, lel: 0 } }, scope),
      ).rejects.toThrow(/atmosfera fora do limite/);
      expect(workPermitSignaturesService.requireDraftSignatures).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('records the opening reading in the history and never trusts the alarm flag from the client', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue(signed());
      repository.create.mockResolvedValue(workPermit({}));

      await service.create({ ...basePayload, alarm: true, gas: { o2: 20.9, co: 0, h2s: 0, lel: 0 } }, scope);

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          alarm: false,
          readings: [{ time: '09:42', text: 'O₂ 20.9% · CO 0 ppm · H₂S 0.0 ppm · LEL 0%' }],
        }),
        expect.any(Function),
      );
    });

    it.each([
      ['sem medição em espaço confinado', { gas: undefined }, /medição atmosférica/],
      ['sem executante', { team: team(['2', 'vigia']) }, /quem vai executar/],
      ['sem vigia', { team: team(['1', 'equipe']) }, /exige um vigia/],
      ['vigia que também executa', { team: team(['1', 'equipe'], ['1', 'vigia']) }, /não pode ter outra função/],
      ['pessoa sem o treinamento da área', { team: team(['3', 'equipe'], ['2', 'vigia']) }, /Pessoa 3: NR-33 não cadastrado/],
      ['matrícula fora do cadastro', { team: team(['9', 'equipe'], ['2', 'vigia']) }, /não encontrada/],
      ['checklist vazio', { checklist: {} }, /sem resposta/],
      ['item NÃO', { checklist: { ...fullChecklist(['confinado']), 'epi:0:0': 'nao' as const } }, /marcado como NÃO/],
      ['N/A em item obrigatório', { checklist: { ...fullChecklist(['confinado']), 'epi:0:0': 'na' as const } }, /quando aplicável/],
      ['término além de 12 horas', { plannedEnd: '99:00' }, /próximas 12 horas/],
    ])('bloqueia a emissão: %s', async (_label, patch, message) => {
      await expect(service.create({ ...basePayload, ...patch }, scope)).rejects.toThrow(message);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('exige resposta também para os itens cadastrados pela empresa', async () => {
      customItems = [{ id: 'x1', companyGroupId: GROUP_ID, riskAreaId: 'confinado' }];

      await expect(service.create(basePayload, scope)).rejects.toThrow(/sem resposta/);
    });

    it('exige que quem assina como executante esteja entre os executantes', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue([
        signature({ petRole: 'emitente' }),
        signature({ petRole: 'executante', signerTeamMemberRegistration: '2' }),
      ]);

      await expect(service.create(basePayload, scope)).rejects.toThrow(/entre os executantes/);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('grava a validade de 8 horas quando não há término previsto', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue(signed());
      repository.create.mockResolvedValue(workPermit({}));
      const before = Date.now();

      await service.create(basePayload, scope);

      const validUntil = repository.create.mock.calls[0][0].validUntil!.getTime();
      expect(validUntil - before).toBeGreaterThanOrEqual(8 * 3_600_000);
      expect(validUntil - before).toBeLessThan(8 * 3_600_000 + 5_000);
    });

    it('passes the canonical opening snapshot (not the raw body) to requireDraftSignatures', async () => {
      workPermitSignaturesService.requireDraftSignatures.mockResolvedValue(signed());
      repository.create.mockResolvedValue(workPermit({}));

      await service.create(basePayload, scope);

      const [draftId, snapshot, roles] = workPermitSignaturesService.requireDraftSignatures.mock.calls[0];
      expect(draftId).toBe('draft-1');
      expect(roles).toEqual(['emitente', 'executante', 'vigia']);
      expect(snapshot).toMatchObject({ areas: ['confinado'], location: 'Silo de milho 04' });
      expect(snapshot).not.toHaveProperty('draftId');
      expect(snapshot).not.toHaveProperty('technician');
    });
  });

  describe('addReading — validade', () => {
    it('recusa medição em PET vencida', async () => {
      repository.findById.mockResolvedValue(workPermit({ validUntil: new Date(Date.now() - 1000) }));

      await expect(
        service.addReading('PET-2026-0419', { gas: { o2: 20.9, co: 0, h2s: 0, lel: 0 } }),
      ).rejects.toThrow(/venceu/);
      expect(repository.addReading).not.toHaveBeenCalled();
    });
  });

  describe('close — tenant isolation', () => {
    it('throws NotFoundException when the permit does not exist', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(service.close('unknown-id', { end: '10:00', durationMinutes: 30 })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns the closed permit when it exists', async () => {
      repository.findById.mockResolvedValue(workPermit({}));
      const closed = workPermit({ status: 'fechada', end: '10:00', durationMinutes: 30 });
      repository.close.mockResolvedValue(closed);

      const result = await service.close('PET-2026-0419', { end: '10:00', durationMinutes: 30 });

      expect(result).toBe(closed);
    });

    it('rejects closing a PET that belongs to a different tenant, as if it did not exist', async () => {
      repository.findById.mockResolvedValue(workPermit({ companyGroupId: 'other-group' }));

      await expect(
        service.close(
          'PET-2026-0419',
          { end: '10:00', durationMinutes: 30 },
          { role: 'gestor', companyGroupId: GROUP_ID, branchId: null },
        ),
      ).rejects.toThrow(NotFoundException);
      expect(repository.close).not.toHaveBeenCalled();
    });
  });

  describe('close — alarme em aberto', () => {
    const data = { end: '10:00', durationMinutes: 30 };

    beforeEach(() => {
      repository.findById.mockResolvedValue(workPermit({}));
      repository.close.mockResolvedValue(workPermit({ status: 'fechada' }));
    });

    it('não encerra sem a confirmação quando o alarme da PET está aberto', async () => {
      ownAlarm = { triggeredAt: new Date() };

      await expect(service.close('PET-2026-0419', data)).rejects.toThrow(ConflictException);
      expect(repository.close).not.toHaveBeenCalled();
    });

    it('trata a retirada geral aberta do mesmo jeito', async () => {
      generalAlarm = { triggeredAt: new Date(), workPermitId: null, companyGroupId: GROUP_ID, branchId: null, resolvedAt: null };

      await expect(service.close('PET-2026-0419', data)).rejects.toThrow(ConflictException);
    });

    it('encerra com a confirmação, e sem alarme não pede nada', async () => {
      ownAlarm = { triggeredAt: new Date() };
      await service.close('PET-2026-0419', { ...data, alarmAcknowledged: true });

      ownAlarm = null;
      await service.close('PET-2026-0419', data);

      expect(repository.close).toHaveBeenCalledTimes(2);
    });

    it('informa desde quando, só dentro da própria empresa', async () => {
      const triggeredAt = new Date();
      ownAlarm = { triggeredAt };

      await expect(service.openAlarm('PET-2026-0419')).resolves.toEqual({
        since: triggeredAt.toISOString(),
        generalSince: null,
      });
      await expect(
        service.openAlarm('PET-2026-0419', { role: 'gestor', companyGroupId: 'outro', branchId: null }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('close — concurrent requests', () => {
    it('answers 409 when another request closed the PET first', async () => {
      repository.findById
        .mockResolvedValueOnce(workPermit({}))
        .mockResolvedValueOnce(workPermit({ status: 'fechada' }));
      repository.close.mockResolvedValue(null);

      await expect(service.close('PET-2026-0419', { end: '10:00', durationMinutes: 30 })).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('close — with signatureIds (real signatures)', () => {
    const scope = { role: 'tecnico', companyGroupId: GROUP_ID, branchId: null };

    it('derives closedBy from the signature, ignoring any closedBy in the body', async () => {
      repository.findById.mockResolvedValue(workPermit({}));
      workPermitSignaturesService.requireClosingSignatures.mockResolvedValue([
        signature({ signerName: 'Beatriz M. Exemplo' }),
      ]);
      repository.close.mockResolvedValue(workPermit({ status: 'fechada' }));

      await service.close(
        'PET-2026-0419',
        { end: '10:00', durationMinutes: 30, signatureIds: ['sig-1'], closedBy: 'Nome Forjado' },
        scope,
      );

      expect(repository.close).toHaveBeenCalledWith(
        'PET-2026-0419',
        expect.objectContaining({ closedBy: 'Beatriz M. Exemplo' }),
      );
    });

    it('propagates rejection when the referenced signature is missing/invalid', async () => {
      repository.findById.mockResolvedValue(workPermit({}));
      workPermitSignaturesService.requireClosingSignatures.mockRejectedValue(
        new BadRequestException('Assinatura de encerramento não encontrada para esta PET'),
      );

      await expect(
        service.close(
          'PET-2026-0419',
          { end: '10:00', durationMinutes: 30, signatureIds: ['sig-missing'] },
          scope,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(repository.close).not.toHaveBeenCalled();
    });

    it('propagates a 409 when the signed content no longer matches', async () => {
      repository.findById.mockResolvedValue(workPermit({}));
      workPermitSignaturesService.requireClosingSignatures.mockRejectedValue(
        new ConflictException('O conteúdo do encerramento mudou depois de assinado'),
      );

      await expect(
        service.close(
          'PET-2026-0419',
          { end: '10:00', durationMinutes: 30, signatureIds: ['sig-1'] },
          scope,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('passes the canonical closing snapshot (with the permit id) to requireClosingSignatures', async () => {
      repository.findById.mockResolvedValue(workPermit({}));
      workPermitSignaturesService.requireClosingSignatures.mockResolvedValue([signature({})]);
      repository.close.mockResolvedValue(workPermit({ status: 'fechada' }));

      await service.close(
        'PET-2026-0419',
        { end: '10:00', durationMinutes: 30, reason: 'Fim do turno', signatureIds: ['sig-1'] },
        scope,
      );

      const [workPermitId, signatureIds, snapshot] =
        workPermitSignaturesService.requireClosingSignatures.mock.calls[0];
      expect(workPermitId).toBe('PET-2026-0419');
      expect(signatureIds).toEqual(['sig-1']);
      expect(snapshot).toEqual({
        workPermitId: 'PET-2026-0419',
        end: '10:00',
        durationMinutes: 30,
        reason: 'Fim do turno',
      });
    });
  });

  describe('addReading — tenant isolation', () => {
    it('rejects adding a reading to a PET from a different tenant', async () => {
      repository.findById.mockResolvedValue(workPermit({ companyGroupId: 'other-group' }));

      await expect(
        service.addReading(
          'PET-2026-0419',
          { gas: { o2: 20.9, co: 0, h2s: 0, lel: 0 } },
          { role: 'tecnico', companyGroupId: GROUP_ID, branchId: null },
        ),
      ).rejects.toThrow(NotFoundException);
      expect(repository.addReading).not.toHaveBeenCalled();
    });
  });

  describe('findAll (tenant scoping)', () => {
    it('returns every permit for platform-admin, regardless of tenant', async () => {
      const permits = [
        workPermit({ id: 'p1', companyGroupId: GROUP_ID }),
        workPermit({ id: 'p2', companyGroupId: 'other-group' }),
      ];
      repository.findAll.mockResolvedValue(permits);

      await expect(
        service.findAll({ role: 'platform-admin', companyGroupId: null, branchId: null }),
      ).resolves.toEqual(permits);
    });

    it('restricts a branch-scoped caller to only their own branch', async () => {
      const permits = [
        workPermit({ id: 'p1', branchId: 'b1' }),
        workPermit({ id: 'p2', branchId: 'b2' }),
      ];
      repository.findAll.mockResolvedValue(permits);

      const result = await service.findAll({ role: 'tecnico', companyGroupId: GROUP_ID, branchId: 'b1' });

      expect(result.map((p: WorkPermit) => p.id)).toEqual(['p1']);
    });

    it('restricts a group-wide caller to permits of their own company group, regardless of branch', async () => {
      const permits = [
        workPermit({ id: 'p1', companyGroupId: GROUP_ID, branchId: 'b1' }),
        workPermit({ id: 'p2', companyGroupId: GROUP_ID, branchId: null }),
        workPermit({ id: 'p3', companyGroupId: 'other-group', branchId: null }),
      ];
      repository.findAll.mockResolvedValue(permits);

      const result = await service.findAll({ role: 'gestor', companyGroupId: GROUP_ID, branchId: null });

      expect(result.map((p: WorkPermit) => p.id)).toEqual(['p1', 'p2']);
    });
  });
});

describe('WorkPermitsService — link do vigia', () => {
  const scope = { role: 'tecnico', companyGroupId: GROUP_ID, branchId: null };
  const repository = { findById: jest.fn(), setWatchTokenHash: jest.fn(), findByWatchTokenHash: jest.fn() };
  const service = new WorkPermitsService(
    repository as unknown as IWorkPermitRepository,
    {} as BranchesService,
    {} as WorkPermitSignaturesService,
    {} as TeamMembersService,
    {} as ChecklistItemsService,
    {} as UsersService,
    {} as IEvacuationAlertRepository,
  );
  const open = () => workPermit({ validUntil: new Date(Date.now() + 3_600_000) });

  it('guarda só o hash do segredo', async () => {
    repository.findById.mockResolvedValue(open());

    const { token } = await service.createWatchToken('PET-2026-0419', scope);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const hash = repository.setWatchTokenHash.mock.calls[0][1];
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
  });

  it('não gera link para PET encerrada nem de outra empresa', async () => {
    repository.findById.mockResolvedValue(workPermit({ status: 'fechada' }));
    await expect(service.createWatchToken('PET-2026-0419', scope)).rejects.toThrow(ConflictException);
    repository.findById.mockResolvedValue(open());
    await expect(
      service.createWatchToken('PET-2026-0419', { ...scope, companyGroupId: 'outra' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('mostra equipe sem matrícula nem foto e some ao encerrar ou vencer', async () => {
    repository.findByWatchTokenHash.mockResolvedValue({
      ...open(),
      team: [{ name: 'Pessoa 2', registration: '2', role: 'Operador', petRole: 'vigia' }],
    });
    const view = await service.watchView('x'.repeat(43));
    expect(view?.team).toEqual([{ name: 'Pessoa 2', petRole: 'vigia' }]);
    expect(JSON.stringify(view)).not.toContain('registration');

    repository.findByWatchTokenHash.mockResolvedValue(workPermit({ status: 'fechada' }));
    expect(await service.watchView('x'.repeat(43))).toBeNull();
    repository.findByWatchTokenHash.mockResolvedValue(workPermit({ validUntil: new Date(Date.now() - 1000) }));
    expect(await service.watchView('x'.repeat(43))).toBeNull();
  });
});

describe('WorkPermitsService — foto do local', () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  let PNG: Buffer;

  beforeAll(async () => {
    PNG = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#336699' } })
      .withExif({ IFD0: { Make: 'Aparelho' } })
      .png()
      .toBuffer();
  });
  const scope = { role: 'tecnico', companyGroupId: GROUP_ID, branchId: null };
  let service: WorkPermitsService;
  let repository: jest.Mocked<IWorkPermitRepository>;

  beforeEach(() => {
    repository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      close: jest.fn(),
      addReading: jest.fn(),
      savePhoto: jest.fn(),
      findPhoto: jest.fn(),
      updateTenancy: jest.fn(),
      setWatchTokenHash: jest.fn(),
      findByWatchTokenHash: jest.fn(),
    };
    service = new WorkPermitsService(
      repository,
      {} as BranchesService,
      {} as WorkPermitSignaturesService,
      {} as TeamMembersService,
      {} as ChecklistItemsService,
      {} as UsersService,
      {} as IEvacuationAlertRepository,
    );
  });

  it('grava a foto com o tipo detectado pelo conteúdo, ignorando o que o cliente declarou', async () => {
    repository.findById.mockResolvedValue(workPermit({}));
    repository.savePhoto.mockResolvedValue(workPermit({ photoMime: 'image/png' }));

    await service.setPhoto('PET-2026-0419', PNG, scope);

    expect(repository.savePhoto).toHaveBeenCalledWith('PET-2026-0419', 'image/png', expect.any(Buffer));
    const stored = repository.savePhoto.mock.calls[0][2];
    expect((await sharp(stored).metadata()).exif).toBeUndefined();
  });

  it('recusa com 400 um arquivo ilegível que só imita a assinatura de imagem', async () => {
    repository.findById.mockResolvedValue(workPermit({}));

    await expect(service.setPhoto('PET-2026-0419', JPEG, scope)).rejects.toThrow(BadRequestException);
    expect(repository.savePhoto).not.toHaveBeenCalled();
  });

  it('recusa arquivo que não é JPEG, PNG ou WebP', async () => {
    repository.findById.mockResolvedValue(workPermit({}));

    await expect(service.setPhoto('PET-2026-0419', Buffer.from('<svg onload=alert(1)>'), scope)).rejects.toThrow(
      BadRequestException,
    );
    expect(repository.savePhoto).not.toHaveBeenCalled();
  });

  it('recusa corpo vazio e foto acima de 5 MB', async () => {
    repository.findById.mockResolvedValue(workPermit({}));

    await expect(service.setPhoto('PET-2026-0419', Buffer.alloc(0), scope)).rejects.toThrow(BadRequestException);
    const big = Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]);
    await expect(service.setPhoto('PET-2026-0419', big, scope)).rejects.toThrow(PayloadTooLargeException);
  });

  it('não altera a foto de uma PET já encerrada', async () => {
    repository.findById.mockResolvedValue(workPermit({ status: 'fechada' }));

    await expect(service.setPhoto('PET-2026-0419', JPEG, scope)).rejects.toThrow(ConflictException);
    expect(repository.savePhoto).not.toHaveBeenCalled();
  });

  it('trata PET de outro tenant como inexistente, ao gravar e ao ler', async () => {
    repository.findById.mockResolvedValue(workPermit({ companyGroupId: 'outro-grupo' }));

    await expect(service.setPhoto('PET-2026-0419', JPEG, scope)).rejects.toThrow(NotFoundException);
    await expect(service.getPhoto('PET-2026-0419', scope)).rejects.toThrow(NotFoundException);
    expect(repository.findPhoto).not.toHaveBeenCalled();
  });

  it('devolve a foto guardada e 404 quando a PET não tem foto', async () => {
    repository.findById.mockResolvedValue(workPermit({}));
    repository.findPhoto.mockResolvedValueOnce({ mime: 'image/jpeg', data: JPEG });
    await expect(service.getPhoto('PET-2026-0419', scope)).resolves.toEqual({ mime: 'image/jpeg', data: JPEG });

    repository.findPhoto.mockResolvedValueOnce(null);
    await expect(service.getPhoto('PET-2026-0419', scope)).rejects.toThrow(NotFoundException);
  });
});
