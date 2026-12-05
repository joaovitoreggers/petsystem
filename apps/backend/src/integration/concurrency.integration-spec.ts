import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../app/app.module';
import { UsersService } from '../app/users/users.service';
import { signedClosing, signedOpening } from './signed-permit';

/**
 * Requisições simultâneas contra um Postgres real: o que os testes com mocks
 * não mostram é a corrida entre a conferência e a gravação.
 */
describe('PET — requisições simultâneas (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let token: string;
  let groupId: string;

  const PARALLEL = 8;
  const suffix = Date.now();
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());

  const permitBody = (location: string) => ({
    areas: ['confinado'],
    location,
    unit: 'Sede',
    teamSize: 2,
    date: '2026-12-03',
    start: '08:00',
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    // Porta aberta uma vez só: as requisições paralelas usam o mesmo servidor.
    await app.listen(0);

    dataSource = moduleRef.get(DataSource);
    await dataSource.query(
      'TRUNCATE TABLE work_permit_signatures, work_permits, users, branches, company_groups RESTART IDENTITY CASCADE',
    );
    await moduleRef.get(UsersService).create({
      name: 'Root Platform',
      email: `root-${suffix}@petsystem.local`,
      password: 'senha123',
      role: 'platform-admin',
    });
    const login = async (email: string) =>
      (await http().post('/api/auth/login').send({ email, password: 'senha123' }).expect(200)).body
        .accessToken as string;
    token = await login(`root-${suffix}@petsystem.local`);
    groupId = (await http().post('/api/company-groups').set(auth()).send({ name: `Grupo ${suffix}` }).expect(201))
      .body.id;
    await http()
      .post('/api/users')
      .set(auth())
      .send({ name: 'Gestor', email: `gestor-${suffix}@petsystem.local`, password: 'senha123', role: 'gestor', companyGroupId: groupId })
      .expect(201);
    token = await login(`gestor-${suffix}@petsystem.local`);
  });

  afterAll(async () => {
    await app.close();
  });

  it('cria uma única PET quando o mesmo rascunho chega várias vezes ao mesmo tempo', async () => {
    const body = await signedOpening(dataSource, groupId, permitBody('Silo paralelo'));

    const responses = await Promise.all(
      Array.from({ length: PARALLEL }, () => http().post('/api/work-permits').set(auth()).send(body)),
    );

    const statuses = responses.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s !== 201).every((s) => s === 409 || s === 400)).toBe(true);

    const created = responses.find((r) => r.status === 201)!.body;
    const permits = await dataSource.query('SELECT id FROM work_permits WHERE location = $1', ['Silo paralelo']);
    expect(permits).toEqual([{ id: created.id }]);
    const linked = await dataSource.query(
      'SELECT DISTINCT work_permit_id FROM work_permit_signatures WHERE draft_id = $1',
      [body.draftId],
    );
    expect(linked).toEqual([{ work_permit_id: created.id }]);
  });

  it('desfaz a PET quando o vínculo das assinaturas falha', async () => {
    const body = await signedOpening(dataSource, groupId, permitBody('Silo desfeito'));
    await dataSource.query(`
      CREATE OR REPLACE FUNCTION recusa_vinculo() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'falha provocada pelo teste'; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER recusa_vinculo BEFORE UPDATE ON work_permit_signatures
      FOR EACH ROW EXECUTE FUNCTION recusa_vinculo();
    `);
    try {
      await http().post('/api/work-permits').set(auth()).send(body).expect(500);
    } finally {
      await dataSource.query('DROP TRIGGER recusa_vinculo ON work_permit_signatures; DROP FUNCTION recusa_vinculo();');
    }

    const permits = await dataSource.query('SELECT id FROM work_permits WHERE location = $1', ['Silo desfeito']);
    expect(permits).toEqual([]);
    // O rascunho continua utilizável.
    await http().post('/api/work-permits').set(auth()).send(body).expect(201);
  });

  it('encerra a PET uma única vez quando vários encerramentos chegam juntos', async () => {
    const opening = await signedOpening(dataSource, groupId, permitBody('Silo encerrado'));
    const permit = (await http().post('/api/work-permits').set(auth()).send(opening).expect(201)).body;
    const closings = await Promise.all(
      Array.from({ length: PARALLEL }, (_, i) =>
        signedClosing(dataSource, groupId, permit.id, { end: '10:00', durationMinutes: 120, reason: `motivo ${i}` }),
      ),
    );

    const responses = await Promise.all(
      closings.map((body) => http().patch(`/api/work-permits/${permit.id}/close`).set(auth()).send(body)),
    );

    const winners = responses.filter((r) => r.status === 200);
    expect(winners).toHaveLength(1);
    expect(responses.filter((r) => r.status === 409)).toHaveLength(PARALLEL - 1);
    const [row] = await dataSource.query('SELECT status, close_reason FROM work_permits WHERE id = $1', [permit.id]);
    expect(row).toEqual({ status: 'fechada', close_reason: winners[0].body.closeReason });
  });

  it('o link do vigia abre sem sessão e some quando a PET encerra ou o link é trocado', async () => {
    const opening = await signedOpening(dataSource, groupId, permitBody('Silo vigiado'));
    const permit = (await http().post('/api/work-permits').set(auth()).send(opening).expect(201)).body;
    expect(permit.watchTokenHash).toBeUndefined();
    const link = async () =>
      (await http().post(`/api/work-permits/${permit.id}/watch-link`).set(auth()).expect(201)).body.token as string;

    const old = await link();
    const current = await link();
    await http().get(`/api/watch/${old}`).expect(404);
    const view = (await http().get(`/api/watch/${current}`).expect(200)).body;
    expect(view.team).toHaveLength(2);
    expect(JSON.stringify(view)).not.toContain('registration');
    const listed = (await http().get('/api/work-permits').set(auth()).expect(200)).text;
    expect(listed).not.toContain('watchTokenHash');

    const closing = await signedClosing(dataSource, groupId, permit.id, { end: '10:00', durationMinutes: 120, reason: 'fim' });
    await http().patch(`/api/work-permits/${permit.id}/close`).set(auth()).send(closing).expect(200);
    await http().get(`/api/watch/${current}`).expect(404);
  });

  it('o vigia aciona o alarme sem sessão: um só por PET, mesmo com toques simultâneos', async () => {
    const opening = await signedOpening(dataSource, groupId, permitBody('Silo com alarme'));
    const permit = (await http().post('/api/work-permits').set(auth()).send(opening).expect(201)).body;
    const token = (await http().post(`/api/work-permits/${permit.id}/watch-link`).set(auth()).expect(201)).body.token;
    const alarm = `/api/watch/${token}/alarm`;

    expect((await http().get(alarm).expect(200)).body.active).toBe(false);
    const taps = await Promise.all([http().post(alarm), http().post(alarm)]);
    expect(taps.map((r) => r.status)).toContain(200);
    expect(taps.every((r) => r.status === 200 || r.status === 409)).toBe(true);

    const status = (await http().get(alarm).expect(200)).body;
    expect(status.active).toBe(true);
    expect(Object.keys(status).sort()).toEqual(['active', 'brigadeNotified', 'generalSince', 'triggeredAt']);
    const open = (await http().get('/api/evacuation/active').set(auth()).expect(200)).body as { workPermitId: string }[];
    expect(open.filter((a) => a.workPermitId === permit.id)).toHaveLength(1);

    // Encerrar com o alarme aberto exige confirmação, e não desliga o alarme.
    expect((await http().get(`/api/work-permits/${permit.id}/open-alarm`).set(auth()).expect(200)).body.since).toBeTruthy();
    const closing = await signedClosing(dataSource, groupId, permit.id, { end: '10:00', durationMinutes: 30, reason: 'fim' });
    await http().patch(`/api/work-permits/${permit.id}/close`).set(auth()).send(closing).expect(409);
    await http()
      .patch(`/api/work-permits/${permit.id}/close`)
      .set(auth())
      .send({ ...closing, alarmAcknowledged: true })
      .expect(200);
    const after = (await http().get('/api/evacuation/active').set(auth()).expect(200)).body as { workPermitId: string }[];
    expect(after.filter((a) => a.workPermitId === permit.id)).toHaveLength(1);
  });
});
