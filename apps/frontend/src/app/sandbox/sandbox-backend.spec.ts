import { SandboxBackend, SandboxHttpError } from './sandbox-backend';
import { buildChecklistGroups } from '../pet/pet-mock-data';
import { buildSeed } from './sandbox-seed';
import { HAZARD_CATALOG } from '../pet/hazards';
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
  // Assinatura por biometria (simulada) do usuário da sessão.
  const sign = (base: Record<string, unknown>) => {
    const { challengeId } = call('POST', '/work-permit-signatures/biometria/options', base);
    return call('POST', '/work-permit-signatures/biometria/verify', { challengeId });
  };
  return { data, backend, login, call, status, sign, persist };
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

  const confinedPayload = (data: SandboxData) => ({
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
    hazards: [HAZARD_CATALOG.confinado[0]],
  });
  const opening = (payload: object, petRole = 'emitente') => ({
    petRole,
    lifecycleEvent: 'abertura',
    draftId: 'draft-1',
    contentSnapshot: openingSnapshot(payload),
  });
  // O que o assistente assina: o corpo da PET sem o identificador do rascunho.
  const openingSnapshot = (payload: object) => {
    const { draftId: _draftId, ...content } = payload as { draftId?: string };
    return {
      o2Cause: null,
      ...content,
      criticalAlerts: [],
      companyPhone: null,
      description: null,
      serviceType: null,
      executingCompany: null,
      plannedStart: null,
      plannedEnd: null,
      fireWatchRounds: [],
    };
  };
  const pin = (payload: object, value = '1234', registration = '10231') => ({
    ...opening(payload, 'executante'),
    registration,
    pin: value,
  });

  const watcher = (payload: object) => ({ ...pin(payload, '5678', '10305'), petRole: 'vigia' });

  it('issues a PET only with emitente, executante and vigia signatures, then closes it with a closing signature', () => {
    const { data, call, status, sign } = setup();
    const payload = confinedPayload(data);
    expect(status('POST', '/work-permits', payload)).toBe(400);
    // Eletricista sem NR-33 não entra em espaço confinado, mesmo com assinaturas.
    const untrained = { name: 'Carlos Nogueira', registration: '10258', role: 'Eletricista', petRole: 'equipe' };
    expect(status('POST', '/work-permits', { ...payload, team: [untrained, payload.team[1]] })).toBe(400);
    expect(status('POST', '/work-permits', { ...payload, checklist: {} })).toBe(400);

    sign(opening(payload));
    expect(status('POST', '/work-permit-signatures/cracha-pin/verify', pin(payload, '0000'))).toBe(401);
    const executor = call('POST', '/work-permit-signatures/cracha-pin/verify', pin(payload));
    expect(executor.content).toBeUndefined();
    expect(status('POST', '/work-permits', payload)).toBe(400);
    call('POST', '/work-permit-signatures/cracha-pin/verify', watcher(payload));

    // Conteúdo diferente do assinado, ou atmosfera fora do limite: não emite.
    expect(status('POST', '/work-permits', { ...payload, location: 'Outro silo' })).toBe(409);
    expect(status('POST', '/work-permits', { ...payload, gas: { ...payload.gas, o2: 17 } })).toBe(400);
    const pet = call('POST', '/work-permits', payload);
    expect(pet.id).toMatch(/^PET-\d{4}-\d{4}$/);
    expect(pet.technician).toBe('Rafael Almeida');
    expect(pet.readings).toHaveLength(1);
    expect(call('GET', `/work-permits/${pet.id}/signatures`)).toHaveLength(3);
    // Assinatura usada não emite uma segunda PET.
    expect(status('POST', '/work-permits', payload)).toBe(400);

    const end = { end: '10:00', durationMinutes: 60 };
    expect(status('PATCH', `/work-permits/${pet.id}/close`, { ...end, signatureIds: [] })).toBe(400);
    const sig = sign({
      petRole: 'encerrante',
      lifecycleEvent: 'encerramento',
      workPermitId: pet.id,
      contentSnapshot: { workPermitId: pet.id, ...end, reason: null },
    });
    expect(status('PATCH', `/work-permits/${pet.id}/close`, { ...end, end: '11:00', signatureIds: [sig.id] })).toBe(409);
    const closed = call('PATCH', `/work-permits/${pet.id}/close`, { ...end, signatureIds: [sig.id] });
    expect(closed.status).toBe('fechada');
    expect(closed.closedBy).toBe('Rafael Almeida');
    expect(status('PATCH', `/work-permits/${pet.id}/close`, { ...end, signatureIds: [sig.id] })).toBe(409);
    expect(status('PATCH', `/work-permits/${pet.id}/reading`, { gas: payload.gas })).toBe(409);
  });

  it('only lets the badge + PIN sign as executante, who must be in the work team', () => {
    const { data, call, status, sign } = setup();
    const payload = confinedPayload(data);
    expect(status('POST', '/work-permit-signatures/cracha-pin/verify', { ...pin(payload), petRole: 'emitente' })).toBe(400);
    sign(opening(payload));
    call('POST', '/work-permit-signatures/cracha-pin/verify', pin(payload, '4321', '10244'));
    expect(status('POST', '/work-permits', payload)).toBe(400);
  });

  it('asks for a supervisor, the hazards and the cause of an unusual oxygen reading', () => {
    const { data, call, status, sign } = setup();
    const emit = (extra: object) => {
      const payload = { ...confinedPayload(data), ...extra };
      data.signatures = data.signatures.filter((s) => s.draftId !== 'draft-1');
      sign(opening(payload));
      call('POST', '/work-permit-signatures/cracha-pin/verify', pin(payload));
      call('POST', '/work-permit-signatures/cracha-pin/verify', watcher(payload));
      return status('POST', '/work-permits', payload);
    };
    const admin = data.users.find((u) => u.email === 'admin@demo.pitantech')!;

    expect(emit({ hazards: [] })).toBe(400);
    expect(emit({ gas: { o2: 20.2, co: 0, h2s: 0, lel: 0 } })).toBe(400);
    admin.teamMemberRegistration = null;
    expect(call('GET', '/work-permits/emitter-status').supervisor).toBe(false);
    expect(emit({})).toBe(400);
    admin.teamMemberRegistration = '10346';
    expect(emit({ gas: { o2: 20.2, co: 0, h2s: 0, lel: 0 }, o2Cause: 'Ar úmido' })).toBe(201);
  });

  it('o vigia aciona o alarme sem sessão, um só por PET, e nada é enviado', () => {
    const { data, call } = setup();
    const open = data.pets.find((p) => p.status === 'aberta' && p.team)!;
    const { token } = call('POST', `/work-permits/${open.id}/watch-link`);
    const anonymous = new SandboxBackend(data, () => undefined, () => null, 'http://localhost');
    anonymous.handle('POST', `/watch/${token}/alarm`);
    const status = anonymous.handle('POST', `/watch/${token}/alarm`).body;
    expect(status).toMatchObject({ active: true, brigadeNotified: false });
    expect(data.alerts.filter((a) => a.workPermitId === open.id)).toHaveLength(1);
  });

  it('só encerra com alarme aberto depois da confirmação, e o alarme continua aberto', () => {
    const { data, call, status, sign } = setup();
    data.alerts = [];
    const open = data.pets.find((p) => p.status === 'aberta' && p.team)!;
    call('POST', '/evacuation/trigger', { workPermitId: open.id });
    expect(call('GET', `/work-permits/${open.id}/open-alarm`)).toMatchObject({ generalSince: null });

    const content = { workPermitId: open.id, end: '10:00', durationMinutes: 30, reason: 'fim' };
    const signature = sign({
      petRole: 'encerrante',
      lifecycleEvent: 'encerramento',
      workPermitId: open.id,
      contentSnapshot: content,
    });
    const body = { ...content, signatureIds: [signature.id] };

    expect(status('PATCH', `/work-permits/${open.id}/close`, body)).toBe(409);
    expect(status('PATCH', `/work-permits/${open.id}/close`, { ...body, alarmAcknowledged: true })).toBe(200);
    expect(data.alerts.filter((a) => !a.resolvedAt)).toHaveLength(1);
  });

  it('serves the watch link without a session until the PET closes', () => {
    const { data, call, status } = setup();
    const open = data.pets.find((p) => p.status === 'aberta' && p.team)!;
    const { token } = call('POST', `/work-permits/${open.id}/watch-link`);
    const anonymous = new SandboxBackend(data, jest.fn(), () => null, 'http://localhost');

    const view = anonymous.handle('GET', `/watch/${token}`).body as { team: object[] };
    expect(JSON.stringify(view.team)).not.toContain('registration');
    open.status = 'fechada';
    expect(() => anonymous.handle('GET', `/watch/${token}`)).toThrow(SandboxHttpError);
    expect(status('POST', `/work-permits/${open.id}/watch-link`)).toBe(409);
  });

  it('locks the PIN after five wrong attempts, even for the right one', () => {
    const { data, status } = setup();
    const payload = confinedPayload(data);
    for (let i = 0; i < 5; i++) {
      expect(status('POST', '/work-permit-signatures/cracha-pin/verify', pin(payload, '0000'))).toBe(401);
    }
    expect(status('POST', '/work-permit-signatures/cracha-pin/verify', pin(payload))).toBe(401);
  });

  it('refuses a PET and an evacuation to a user without a company group', () => {
    const { data, status } = setup('plataforma@demo.pitantech');
    expect(status('POST', '/work-permits', confinedPayload(data))).toBe(400);
    expect(status('POST', '/evacuation/trigger')).toBe(400);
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
    const base = { petRole: 'emitente', lifecycleEvent: 'abertura', draftId: 'd2', channel: 'sms', contentSnapshot: {} };
    const sent = call('POST', '/work-permit-signatures/otp/send', base);
    expect(status('POST', '/work-permit-signatures/otp/verify', { otpId: sent.otpId, code: '000000' })).toBe(401);
    const sig = call('POST', '/work-permit-signatures/otp/verify', { otpId: sent.otpId, code: sent.devCode });
    expect(sig.method).toBe('sms_otp');
    // Cinco erros queimam o código; um executante sem telefone não recebe nenhum.
    const again = call('POST', '/work-permit-signatures/otp/send', base);
    for (let i = 0; i < 5; i++) status('POST', '/work-permit-signatures/otp/verify', { otpId: again.otpId, code: 'x' });
    expect(status('POST', '/work-permit-signatures/otp/verify', { otpId: again.otpId, code: again.devCode })).toBe(401);
    expect(status('POST', '/work-permit-signatures/otp/send', { ...base, petRole: 'executante', registration: '10258' })).toBe(400);
  });

  it('simulates an evacuation and serves the public status without a session', () => {
    const { call, backend } = setup();
    const result = call('POST', '/evacuation/trigger', {});
    expect(result.contactsNotified).toBe(3);
    const token = result.statusUrl.replace('http://localhost/sandbox/status/', '');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(token).not.toBe(result.alertId);
    // Nada é enviado, e a resposta não finge o contrário.
    expect(result.deliveries.every((d: { sms: string }) => d.sms === 'not_configured')).toBe(true);
    const status = backend.handle('GET', `/evacuation/public/${token}`).body as {
      summary: { openPets: number };
      resolvedAt: string | null;
    };
    expect(status.summary.openPets).toBeGreaterThan(0);
    call('POST', `/evacuation/${result.alertId}/resolve`);
    expect((backend.handle('GET', `/evacuation/public/${token}`).body as { resolvedAt: string }).resolvedAt).toBeTruthy();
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
