import { createHash } from 'crypto';
import { NotFoundException } from '@nestjs/common';
import { EmergencyContact } from '../emergency-contacts/entities/emergency-contact.entity';
import { EmergencyContactsService } from '../emergency-contacts/emergency-contacts.service';
import { WorkPermit } from '../work-permits/entities/work-permit.entity';
import { WorkPermitsService } from '../work-permits/work-permits.service';
import { EvacuationService } from './evacuation.service';
import { InMemoryEphemeralStore } from '../ephemeral-store/in-memory-ephemeral-store';
import { EvacuationAlert } from './entities/evacuation-alert.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { IEvacuationAlertRepository } from './repositories/evacuation-alert-repository.interface';

const GROUP_ID = 'gggggggg-gggg-gggg-gggg-gggggggggggg';

function alert(overrides: Partial<EvacuationAlert>): EvacuationAlert {
  return {
    id: 'alert-1',
    workPermitId: null,
    companyGroupId: GROUP_ID,
    branchId: null,
    triggeredAt: new Date(),
    resolvedAt: null,
    brigadeNotified: null,
    publicTokenHash: null,
    ...overrides,
  };
}

function permit(overrides: Partial<WorkPermit>): WorkPermit {
  return {
    id: 'PET-2026-0001',
    areas: ['confinado'],
    location: 'Silo 04',
    unit: 'Matelândia',
    companyGroupId: GROUP_ID,
    branchId: null,
    teamSize: 3,
    date: '2026-09-23',
    start: '08:00',
    end: '',
    timeLabel: '08:00',
    technician: 'João',
    status: 'aberta',
    coordinates: '',
    alarm: false,
    createdAt: new Date(),
    ...overrides,
  } as WorkPermit;
}

function contact(overrides: Partial<EmergencyContact>): EmergencyContact {
  return {
    id: 'contact-1',
    name: 'Marina',
    phone: '+5545999999999',
    companyGroupId: GROUP_ID,
    branchId: null,
    createdAt: new Date(),
    ...overrides,
  };
}

describe('EvacuationService', () => {
  let service: EvacuationService;
  let repository: jest.Mocked<IEvacuationAlertRepository>;
  let workPermitsService: jest.Mocked<Pick<WorkPermitsService, 'findById' | 'findAll' | 'findByWatchToken'>>;
  let emergencyContactsService: jest.Mocked<Pick<EmergencyContactsService, 'findAll'>>;
  let notificationsService: jest.Mocked<Pick<NotificationsService, 'buildStatusLink' | 'notifyContacts'>>;

  beforeEach(() => {
    repository = {
      findById: jest.fn(),
      create: jest.fn(),
      markResolved: jest.fn(), findUnresolved: jest.fn().mockResolvedValue([]), findByPublicTokenHash: jest.fn(),
      setBrigadeNotified: jest.fn(), setPublicTokenHash: jest.fn(),
      findUnresolvedByWorkPermit: jest.fn().mockResolvedValue([]),
    };
    workPermitsService = { findById: jest.fn(), findAll: jest.fn(), findByWatchToken: jest.fn() };
    emergencyContactsService = { findAll: jest.fn().mockResolvedValue([]) };
    notificationsService = {
      buildStatusLink: jest.fn((id: string) => `http://app/status/${id}`),
      notifyContacts: jest.fn().mockResolvedValue([]),
    };
    service = new EvacuationService(
      repository,
      workPermitsService as unknown as WorkPermitsService,
      emergencyContactsService as unknown as EmergencyContactsService,
      notificationsService as unknown as NotificationsService,
      new InMemoryEphemeralStore(),
    );
  });

  describe('trigger', () => {
    it('creates an alert without a work permit when none is given', async () => {
      repository.create.mockResolvedValue(alert({ id: 'alert-1' }));

      const result = await service.trigger(null, { role: 'gestor', companyGroupId: GROUP_ID, branchId: null });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ workPermitId: null, companyGroupId: GROUP_ID }),
      );
      expect(result.alertId).toBe('alert-1');
      // O link leva um token aleatório, não o id; o banco recebe só o hash.
      const token = result.statusUrl.split('/status/')[1];
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(repository.create.mock.calls[0][0].publicTokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    });

    it('looks up the work permit and notifies every contact in the caller tenant', async () => {
      const p = permit({ id: 'PET-2026-0001' });
      workPermitsService.findById.mockResolvedValue(p);
      repository.create.mockResolvedValue(alert({ id: 'alert-2', workPermitId: p.id }));
      const contacts = [contact({ id: 'c1' }), contact({ id: 'c2' })];
      emergencyContactsService.findAll.mockResolvedValue(contacts);
      notificationsService.notifyContacts.mockResolvedValue([
        { contactId: 'c1', sms: 'sent', whatsapp: 'sent' },
        { contactId: 'c2', sms: 'failed', whatsapp: 'not_configured' },
      ]);

      const result = await service.trigger('PET-2026-0001', {
        role: 'gestor',
        companyGroupId: GROUP_ID,
        branchId: null,
      });

      expect(notificationsService.notifyContacts).toHaveBeenCalledWith(
        contacts,
        expect.stringContaining('Silo 04'),
      );
      expect(result.contactsNotified).toBe(2);
      expect(result.deliveries).toHaveLength(2);
    });
  });

  describe('resolve', () => {
    it('rejects resolving an alert from a different tenant, as if it did not exist', async () => {
      repository.findById.mockResolvedValue(alert({ companyGroupId: 'other-group' }));

      await expect(
        service.resolve('alert-1', { role: 'gestor', companyGroupId: GROUP_ID, branchId: null }),
      ).rejects.toThrow(NotFoundException);
      expect(repository.markResolved).not.toHaveBeenCalled();
    });

    it('marks the alert resolved for a caller in the same tenant', async () => {
      repository.findById.mockResolvedValue(alert({ companyGroupId: GROUP_ID }));

      await service.resolve('alert-1', { role: 'gestor', companyGroupId: GROUP_ID, branchId: null });

      expect(repository.markResolved).toHaveBeenCalledWith('alert-1');
    });
  });

  describe('getPublicStatus', () => {
    it('returns null for an unknown token', async () => {
      repository.findByPublicTokenHash.mockResolvedValue(null);

      await expect(service.getPublicStatus('nope')).resolves.toBeNull();
    });

    it('returns the work permit snapshot when the alert targets one', async () => {
      repository.findByPublicTokenHash.mockResolvedValue(alert({ workPermitId: 'PET-2026-0001' }));
      workPermitsService.findById.mockResolvedValue(permit({ id: 'PET-2026-0001' }));

      const status = await service.getPublicStatus('alert-1');

      expect(status?.workPermit?.location).toBe('Silo 04');
      expect(status?.summary).toBeNull();
    });

    it('returns an open-permits summary when the alert has no specific work permit', async () => {
      repository.findByPublicTokenHash.mockResolvedValue(alert({ workPermitId: null }));
      workPermitsService.findAll.mockResolvedValue([
        permit({ id: 'PET-2026-0001', status: 'aberta', teamSize: 2, unit: 'Matelândia' }),
        permit({ id: 'PET-2026-0002', status: 'fechada', teamSize: 5, unit: 'Medianeira' }),
      ]);

      const status = await service.getPublicStatus('alert-1');

      expect(status?.workPermit).toBeNull();
      expect(status?.summary).toEqual({ openPets: 1, peopleInField: 2, units: 1 });
    });

    it('summarizes only the alert tenant, never with platform-wide privileges', async () => {
      repository.findByPublicTokenHash.mockResolvedValue(alert({ workPermitId: null }));
      workPermitsService.findAll.mockResolvedValue([]);

      await service.getPublicStatus('alert-1');

      expect(workPermitsService.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'public-status', companyGroupId: GROUP_ID }),
      );
    });

    it('expires the public link a day after the evacuation is resolved, or a week if never resolved', async () => {
      const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
      repository.findByPublicTokenHash.mockResolvedValue(alert({ resolvedAt: daysAgo(2) }));
      await expect(service.getPublicStatus('alert-1')).resolves.toBeNull();

      repository.findByPublicTokenHash.mockResolvedValue(alert({ triggeredAt: daysAgo(8) }));
      await expect(service.getPublicStatus('alert-1')).resolves.toBeNull();
    });
  });

  describe('alarme do vigia', () => {
    const delivered = [{ contactId: 'contact-1', sms: 'sent' as const, whatsapp: 'failed' as const }];
    // Repositório de mentira com memória: o alarme criado passa a estar aberto.
    function remember() {
      const stored: EvacuationAlert[] = [];
      repository.create.mockImplementation(async (data) => {
        const created = alert({ ...data, id: `alert-${stored.length + 1}` });
        stored.push(created);
        return created;
      });
      repository.setBrigadeNotified.mockImplementation(async (id, notified) => {
        const found = stored.find((a) => a.id === id);
        if (found) found.brigadeNotified = notified;
      });
      repository.findUnresolvedByWorkPermit.mockImplementation(async (id) => stored.filter((a) => a.workPermitId === id));
      return stored;
    }

    beforeEach(() => {
      workPermitsService.findByWatchToken.mockResolvedValue(permit({}));
      emergencyContactsService.findAll.mockResolvedValue([contact({})]);
    });

    it('avisa a brigada uma vez só, por mais que o vigia toque', async () => {
      const stored = remember();
      notificationsService.notifyContacts.mockResolvedValue(delivered);

      const first = await service.triggerFromWatch('token');
      const second = await service.triggerFromWatch('token');

      expect(first).toMatchObject({ active: true, brigadeNotified: true });
      expect(second.active).toBe(true);
      expect(stored).toHaveLength(1);
      expect(notificationsService.notifyContacts).toHaveBeenCalledTimes(1);
      expect(notificationsService.notifyContacts.mock.calls[0][1]).toContain('PELO VIGIA - Silo 04');
    });

    it('se nenhuma mensagem saiu, o toque seguinte reenvia o mesmo alarme', async () => {
      const stored = remember();

      await expect(service.triggerFromWatch('token')).resolves.toMatchObject({ brigadeNotified: false });
      notificationsService.notifyContacts.mockResolvedValue(delivered);
      await expect(service.triggerFromWatch('token')).resolves.toMatchObject({ brigadeNotified: true });

      expect(stored).toHaveLength(1);
      expect(repository.setPublicTokenHash).toHaveBeenCalledTimes(1);
    });

    it('link que não vale mais não aciona nada', async () => {
      workPermitsService.findByWatchToken.mockResolvedValue(null);

      await expect(service.triggerFromWatch('token')).rejects.toBeInstanceOf(NotFoundException);
      expect(repository.create).not.toHaveBeenCalled();
      expect(notificationsService.notifyContacts).not.toHaveBeenCalled();
    });

    it('mostra a retirada geral sem confundi-la com o alarme da PET', async () => {
      repository.findUnresolved.mockResolvedValue([alert({ workPermitId: null })]);

      await expect(service.watchAlarmStatus('token')).resolves.toMatchObject({
        active: false,
        generalSince: expect.any(String),
      });
    });
  });
});
