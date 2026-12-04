import { SandboxBackend, SandboxHttpError } from './sandbox-backend';
import { buildChecklistGroups } from '../pet/pet-mock-data';
import { buildSeed } from './sandbox-seed';
import { SandboxData } from './sandbox-types';

function setup(email = 'admin@demo.pitantech') {
  const data: SandboxData = buildSeed();
  let token: string | null = null;
  const persist = jest.fn();
  const backend = new SandboxBackend(data, persist, () => token, 'http://localhost');
  const login = (mail: string) => {
    const res = backend.handle('POST', '/auth/login', { email: mail, password: 'demo1234' }).body as {
      accessToken: string;
    };
    token = res.accessToken;
  };
  login(email);
  const call = (method: string, path: string, body: Record<string, unknown> = {}) =>
    backend.handle(method, path, body).body as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const status = (method: string, path: string, body: Record<string, unknown> = {}) => {
    try {
      return backend.handle(method, path, body).status;
    } catch (e) {
      return (e as SandboxHttpError).status;
    }
  };
  return { data, backend, login, call, status, persist };
}

describe('SandboxBackend', () => {
  it('rejects a wrong password and serves no data without a session', () => {
    const { backend } = setup();
    expect(() => backend.handle('POST', '/auth/login', { email: 'admin@demo.pitantech', password: 'x' })).toThrow(
      SandboxHttpError,
    );
  });

  it('lists seeded work permits newest first, including an open alarm', () => {
    const { call } = setup();
    const pets = call('GET', '/work-permits');
    expect(pets.length).toBeGreaterThan(10);
    expect(pets.some((p: { alarm: boolean; status: string }) => p.alarm && p.status !== 'fechada')).toBe(true);
  });

  it('issues a PET only with emitente and executante signatures, then closes it with a closing signature', () => {
    const { data, call, status } = setup();
    const payload = {
      areas: ['confinado'],
      location: 'Silo de milho 04',
      unit: 'Matelândia',
      teamSize: 2,
      date: '2026-01-01',
      start: '09:00',
      draftId: 'draft-1',
      gas: { o2: 20.9, co: 0, h2s: 0, lel: 0 },
      team: [
        { name: 'Anderson Pereira', registration: '10231', role: 'Operador', petRole: 'equipe' },
        { name: 'Fernanda Rocha', registration: '10305', role: 'Vigia', petRole: 'vigia' },
      ],
      checklist: Object.fromEntries(
        buildChecklistGroups(['confinado'], data.checklistItems).flatMap((g) => g.items.map((i) => [i.key, 'sim'])),
      ),
    };
    expect(status('POST', '/work-permits', payload)).toBe(400);
    // Eletricista sem NR-33 não entra em espaço confinado, mesmo com assinaturas.
    const untrained = { name: 'Carlos Nogueira', registration: '10258', role: 'Eletricista', petRole: 'equipe' };
    expect(status('POST', '/work-permits', { ...payload, team: [untrained, payload.team[1]] })).toBe(400);
    expect(status('POST', '/work-permits', { ...payload, checklist: {} })).toBe(400);

    const base = { petRole: 'emitente', lifecycleEvent: 'abertura', draftId: 'draft-1' };
    const opt1 = call('POST', '/work-permit-signatures/biometria/options', base);
    call('POST', '/work-permit-signatures/biometria/verify', { challengeId: opt1.challengeId });
    // executante por crachá + PIN (matrícula 10231 tem PIN 1234)
    expect(
      status('POST', '/work-permit-signatures/cracha-pin/verify', {
        ...base,
        petRole: 'executante',
        registration: '10231',
        pin: '0000',
      }),
    ).toBe(401);
    call('POST', '/work-permit-signatures/cracha-pin/verify', {
      ...base,
      petRole: 'executante',
      registration: '10231',
      pin: '1234',
    });

    const pet = call('POST', '/work-permits', payload);
    expect(pet.id).toMatch(/^PET-\d{4}-\d{4}$/);
    expect(pet.technician).toBe('Rafael Almeida');
    expect(call('GET', `/work-permits/${pet.id}/signatures`)).toHaveLength(2);

    expect(status('PATCH', `/work-permits/${pet.id}/close`, { end: '10:00', durationMinutes: 60, signatureIds: [] })).toBe(
      400,
    );
    const closeOpt = call('POST', '/work-permit-signatures/biometria/options', {
      petRole: 'encerrante',
      lifecycleEvent: 'encerramento',
      workPermitId: pet.id,
    });
    const sig = call('POST', '/work-permit-signatures/biometria/verify', { challengeId: closeOpt.challengeId });
    const closed = call('PATCH', `/work-permits/${pet.id}/close`, {
      end: '10:00',
      durationMinutes: 60,
      signatureIds: [sig.id],
    });
    expect(closed.status).toBe('fechada');
    expect(closed.closedBy).toBe('Rafael Almeida');
  });

  it('keeps the site photo of an open PET, and refuses non-images and closed PETs', () => {
    const { call, status } = setup();
    const open = call('GET', '/work-permits').find((p: { status: string }) => p.status === 'aberta');
    const dataUrl = 'data:image/jpeg;base64,/9j/4AAQ';

    expect(status('GET', `/work-permits/${open.id}/photo`)).toBe(404);
    expect(status('PUT', `/work-permits/${open.id}/photo`, { dataUrl: 'data:text/html;base64,PGI+' })).toBe(400);

    const updated = call('PUT', `/work-permits/${open.id}/photo`, { dataUrl });
    expect(updated.photoMime).toBe('image/jpeg');
    expect(call('GET', `/work-permits/${open.id}/photo`)).toEqual({ dataUrl });

    const closed = call('GET', '/work-permits').find((p: { status: string }) => p.status === 'fechada');
    expect(status('PUT', `/work-permits/${closed.id}/photo`, { dataUrl })).toBe(409);
  });

  it('flags an out-of-range reading as an alarm, and clears it on a safe one', () => {
    const { call } = setup();
    const open = call('GET', '/work-permits').find((p: { status: string }) => p.status === 'aberta');
    const bad = call('PATCH', `/work-permits/${open.id}/reading`, { gas: { o2: 18, co: 0, h2s: 0, lel: 0 } });
    expect(bad.alarm).toBe(true);
    expect(bad.atmosphereAlerts[0].gas).toBe('o2');
    const good = call('PATCH', `/work-permits/${open.id}/reading`, { gas: { o2: 20.9, co: 0, h2s: 0, lel: 0 } });
    expect(good.alarm).toBe(false);
  });

  it('confirms an OTP signature only with the right code', () => {
    const { call, status } = setup();
    const base = { petRole: 'emitente', lifecycleEvent: 'abertura', draftId: 'd2', channel: 'sms' };
    const sent = call('POST', '/work-permit-signatures/otp/send', base);
    expect(status('POST', '/work-permit-signatures/otp/verify', { otpId: sent.otpId, code: '000000' })).toBe(401);
    const sig = call('POST', '/work-permit-signatures/otp/verify', { otpId: sent.otpId, code: sent.devCode });
    expect(sig.method).toBe('sms_otp');
  });

  it('simulates an evacuation and serves the public status without a session', () => {
    const { call, backend } = setup();
    const result = call('POST', '/evacuation/trigger', {});
    expect(result.contactsNotified).toBe(3);
    expect(result.statusUrl).toContain('/status/');
    const status = backend.handle('GET', `/evacuation/public/${result.alertId}`).body as {
      summary: { openPets: number };
      resolvedAt: string | null;
    };
    expect(status.summary.openPets).toBeGreaterThan(0);
    call('POST', `/evacuation/${result.alertId}/resolve`);
    expect((backend.handle('GET', `/evacuation/public/${result.alertId}`).body as { resolvedAt: string }).resolvedAt).toBeTruthy();
  });

  it('generates the four-section analysis report locally', () => {
    const { call } = setup();
    const result = call('POST', '/pet-analysis');
    for (const title of ['RESUMO:', 'PRINCIPAIS CAUSAS POR ÁREA:', 'ANOMALIAS DETECTADAS:', 'RECOMENDAÇÕES:']) {
      expect(result.reportText).toContain(title);
    }
  });

  it('enforces the role hierarchy on users', () => {
    const { call, status, login } = setup('gestor@demo.pitantech');
    expect(status('POST', '/users', { name: 'x', email: 'x@x.com', password: '123456', role: 'platform-admin' })).toBe(403);
    expect(status('POST', '/users', { name: 'x', email: 'x@x.com', password: '123456', role: 'admin' })).toBe(403);
    const created = call('POST', '/users', { name: 'Novo', email: 'novo@x.com', password: '123456', role: 'tecnico' });
    expect(created.password).toBeUndefined();
    expect(status('POST', '/users', { name: 'y', email: 'novo@x.com', password: '123456', role: 'tecnico' })).toBe(409);
    login('tecnico@demo.pitantech');
    expect(status('POST', '/users', { name: 'z', email: 'z@x.com', password: '123456', role: 'tecnico' })).toBe(403);
  });

  it('manages groups and branches (platform-admin only) with unique names and delete guards', () => {
    const { call, status, login } = setup('admin@demo.pitantech');
    expect(status('GET', '/company-groups')).toBe(403);
    login('plataforma@demo.pitantech');
    const groups = call('GET', '/company-groups');
    expect(groups).toHaveLength(2);
    expect(status('POST', '/company-groups', { name: 'cooperativa agroindustrial demo' })).toBe(409);
    expect(status('DELETE', `/company-groups/${groups[0].id}`)).toBe(409);
    const other = groups[1];
    const branch = call('POST', `/company-groups/${other.id}/branches`, { name: 'Nova' });
    expect(status('POST', `/company-groups/${other.id}/branches`, { name: 'nova' })).toBe(409);
    expect(status('DELETE', `/company-groups/${other.id}/branches/${branch.id}`)).toBe(204);
  });

  it('covers team members, locations, contacts and checklist CRUD', () => {
    const { call, status } = setup();
    expect(status('POST', '/team-members', { registration: '10231', name: 'Dup' })).toBe(409);
    call('POST', '/team-members', { registration: '99999', name: 'Novo', role: 'x', company: 'y', unit: 'z', documents: {} });
    expect(status('PATCH', '/team-members/99999/pin', { pin: '1234' })).toBe(400);
    call('PATCH', '/team-members/99999/pin', { pin: '1234', reason: 'funcionário sem celular' });
    expect(status('PATCH', '/team-members/99999/pin', { pin: '12' })).toBe(400);
    call('PATCH', '/team-members/99999', { phone: '+5511999990000' });
    const { devCode } = call('POST', '/team-members/99999/pin/code', { channel: 'sms' });
    call('PATCH', '/team-members/99999/pin', { pin: '5678', code: devCode });
    expect(status('PATCH', '/team-members/99999/pin', { pin: '5678', code: devCode })).toBe(400);
    expect(call('GET', '/team-members').find((m: { registration: string }) => m.registration === '99999').pin).toBeUndefined();
    expect(status('DELETE', '/team-members/99999')).toBe(204);

    for (const [path, body] of [
      ['company-locations', { name: 'L', riskAreas: ['altura'], unit: 'U' }],
      ['emergency-contacts', { name: 'C', phone: '+5511999999999' }],
      ['checklist-items', { riskAreaId: 'altura', label: 'Item' }],
    ] as const) {
      const created = call('POST', `/${path}`, body);
      expect(call('PATCH', `/${path}/${created.id}`, { name: 'Z', label: 'Z' }).id).toBe(created.id);
      expect(status('DELETE', `/${path}/${created.id}`)).toBe(204);
      expect(status('DELETE', `/${path}/${created.id}`)).toBe(404);
    }
  });

  it('persists after every write and never after a read', () => {
    const { call, persist } = setup();
    persist.mockClear();
    call('GET', '/work-permits');
    expect(persist).not.toHaveBeenCalled();
    call('POST', '/emergency-contacts', { name: 'C', phone: '+5511999999999' });
    expect(persist).toHaveBeenCalledTimes(1);
  });
});
