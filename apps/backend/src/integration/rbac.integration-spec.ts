import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../app/app.module';
import { Permission, PERMISSIONS } from '../app/auth/permissions';
import { UsersService } from '../app/users/users.service';

const ROLES = ['admin', 'gestor', 'tecnico', 'porteiro', 'operador'] as const;
const NOWHERE = '00000000-0000-4000-8000-000000000000';

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

// A matriz decidida com o dono do produto, rota a rota. Os pedidos vão vazios
// ou para ids inexistentes: o que se confere é só quem passa pelo guard.
const ROUTES: [Method, string, Permission][] = [
  ['post', '/work-permits', 'pet.emitir'],
  ['patch', `/work-permits/${NOWHERE}/close`, 'pet.encerrar'],
  ['patch', `/work-permits/${NOWHERE}/reading`, 'pet.medir'],
  ['put', `/work-permits/${NOWHERE}/photo`, 'pet.medir'],
  ['get', '/work-permits/emitter-status', 'pet.emitir'],
  ['post', `/work-permits/${NOWHERE}/watch-link`, 'pet.assinar'],
  ['get', `/work-permits/${NOWHERE}/open-alarm`, 'pet.encerrar'],
  ['post', '/work-permit-signatures/biometria/options', 'pet.assinar'],
  ['post', '/work-permit-signatures/biometria/verify', 'pet.assinar'],
  ['post', '/work-permit-signatures/cracha-pin/verify', 'pet.assinar'],
  ['post', '/work-permit-signatures/otp/send', 'pet.assinar'],
  ['post', '/work-permit-signatures/otp/verify', 'pet.assinar'],
  ['get', `/work-permit-signatures/draft/${NOWHERE}`, 'pet.assinar'],
  ['post', '/evacuation/trigger', 'evacuacao.disparar'],
  ['get', '/evacuation/active', 'evacuacao.encerrar'],
  ['post', `/evacuation/${NOWHERE}/resolve`, 'evacuacao.encerrar'],
  ['post', '/team-members', 'funcionario.cadastrar'],
  ['patch', '/team-members/nope', 'funcionario.alterar'],
  ['delete', '/team-members/nope', 'funcionario.alterar'],
  ['post', '/team-members/nope/pin/code', 'funcionario.pin'],
  ['patch', '/team-members/nope/pin', 'funcionario.pin'],
  ['get', '/employees', 'risco.listar'],
  ['get', `/employees/${NOWHERE}`, 'risco.listar'],
  ['post', '/employees', 'risco.alterar'],
  ['patch', `/employees/${NOWHERE}`, 'risco.alterar'],
  ['delete', `/employees/${NOWHERE}`, 'risco.alterar'],
  ...['checklist-items', 'company-locations', 'emergency-contacts', 'companies', 'work-teams'].flatMap(
    (resource): [Method, string, Permission][] => [
      ['post', `/${resource}`, 'cadastro.alterar'],
      ['patch', `/${resource}/${NOWHERE}`, 'cadastro.alterar'],
      ['delete', `/${resource}/${NOWHERE}`, 'cadastro.alterar'],
    ],
  ),
  ['get', '/users', 'usuario.gerir'],
  ['get', `/users/${NOWHERE}`, 'usuario.gerir'],
  ['post', '/users', 'usuario.gerir'],
  ['patch', `/users/${NOWHERE}`, 'usuario.gerir'],
  ['delete', `/users/${NOWHERE}`, 'usuario.gerir'],
  ['post', '/pet-analysis', 'ia.analisar'],
];

const OPEN_TO_ALL = [
  '/work-permits',
  '/team-members',
  '/emergency-contacts',
  '/company-locations',
  '/checklist-items',
  '/companies',
  '/work-teams',
];

describe('RBAC (integration)', () => {
  let app: INestApplication;
  let root: string;
  let group: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const suffix = `${Date.now()}-rbac`;
  const email = (label: string) => `${label}-${suffix}@petsystem.local`;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const previousThrottle = process.env.THROTTLE_DISABLED;

  async function login(address: string) {
    const res = await http().post('/api/auth/login').send({ email: address, password: 'senha123' }).expect(200);
    return res.body.accessToken as string;
  }

  async function createUser(label: string, role: string) {
    const res = await http()
      .post('/api/users')
      .set(auth(root))
      .send({ name: label, email: email(label), password: 'senha123', role, companyGroupId: group })
      .expect(201);
    ids[label] = res.body.id;
    tokens[label] = await login(email(label));
  }

  beforeAll(async () => {
    // A varredura faz mais pedidos por minuto do que os limites permitem.
    process.env.THROTTLE_DISABLED = 'true';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    await moduleRef.get(UsersService).create({ name: 'Root', email: email('root'), password: 'senha123', role: 'platform-admin' });
    root = await login(email('root'));
    const created = await http().post('/api/company-groups').set(auth(root)).send({ name: `Grupo ${suffix}` }).expect(201);
    group = created.body.id;
    for (const role of ROLES) await createUser(role, role);
  });

  afterAll(async () => {
    await app.close();
    if (previousThrottle === undefined) delete process.env.THROTTLE_DISABLED;
    else process.env.THROTTLE_DISABLED = previousThrottle;
  });

  it.each(ROUTES)('%s %s exige %s', async (method, path, permission) => {
    for (const role of ROLES) {
      const res = await http()[method](`/api${path}`).set(auth(tokens[role])).send({});
      const allowed = (PERMISSIONS[permission] as readonly string[]).includes(role);
      expect([role, res.status === 403]).toEqual([role, !allowed]);
    }
  });

  it.each(OPEN_TO_ALL)('GET %s continua visível a todos os perfis', async (path) => {
    for (const role of ROLES) await http().get(`/api${path}`).set(auth(tokens[role])).expect(200);
  });

  it('porteiro e operador veem só apto / não apto, sem telefone nem documentos', async () => {
    for (const [registration, date] of [['OK', '2999-01-01'], ['VENCIDO', '2000-01-01']]) {
      await http()
        .post('/api/team-members')
        .set(auth(tokens['gestor']))
        .send({ registration, name: registration, role: 'x', company: 'y', unit: 'z', documents: { ASO: date }, phone: '+5545999990000' })
        .expect(201);
    }
    for (const role of ['porteiro', 'operador']) {
      const res = await http().get('/api/team-members').set(auth(tokens[role])).expect(200);
      const byRegistration = Object.fromEntries(res.body.map((m: { registration: string }) => [m.registration, m]));
      expect(byRegistration['OK']).toMatchObject({ fit: true, phone: null, documents: {} });
      expect(byRegistration['VENCIDO']).toMatchObject({ fit: false, phone: null, documents: {} });
      expect(JSON.stringify(res.body)).not.toContain('999990000');
    }
    const full = await http().get('/api/team-members').set(auth(tokens['tecnico'])).expect(200);
    expect(full.body[0].documents.ASO).toBeDefined();
    expect(full.body[0].fit).toBeUndefined();
  });

  it('o alerta disparado por um porteiro pode ser visto e encerrado pelo técnico', async () => {
    const alert = await http().post('/api/evacuation/trigger').set(auth(tokens['porteiro'])).send({}).expect(200);
    const active = await http().get('/api/evacuation/active').set(auth(tokens['tecnico'])).expect(200);
    expect(active.body.map((a: { alertId: string }) => a.alertId)).toContain(alert.body.alertId);

    await http().post(`/api/evacuation/${alert.body.alertId}/resolve`).set(auth(tokens['tecnico'])).expect(204);

    const after = await http().get('/api/evacuation/active').set(auth(tokens['tecnico'])).expect(200);
    expect(after.body.map((a: { alertId: string }) => a.alertId)).not.toContain(alert.body.alertId);
  });

  it('gestor não gerencia pares; admin gerencia', async () => {
    await createUser('gestor-par', 'gestor');
    await createUser('admin-par', 'admin');
    const patch = (who: string, target: string, body: object) =>
      http().patch(`/api/users/${ids[target]}`).set(auth(tokens[who])).send(body);

    await patch('gestor', 'gestor-par', { password: 'outrasenha1' }).expect(403);
    await http().delete(`/api/users/${ids['gestor-par']}`).set(auth(tokens['gestor'])).expect(403);
    await patch('gestor', 'tecnico', { role: 'gestor' }).expect(403);
    await http()
      .post('/api/users')
      .set(auth(tokens['gestor']))
      .send({ name: 'n', email: email('novo-gestor'), password: 'senha1234', role: 'gestor' })
      .expect(403);
    await patch('gestor', 'gestor', { name: 'Eu mesmo', role: 'gestor' }).expect(200);
    await patch('gestor', 'tecnico', { name: 'Subordinado' }).expect(200);
    await patch('admin', 'admin-par', { name: 'Par' }).expect(200);
  });
});
