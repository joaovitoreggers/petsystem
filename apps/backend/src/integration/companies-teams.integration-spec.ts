import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../app/app.module';
import { RegistryBackfillService } from '../app/companies/registry-backfill.service';
import { SITE_PHOTO_BODY_PARSER } from '../app/work-permits/site-photo';
import { UsersService } from '../app/users/users.service';
import { DataSource } from 'typeorm';

/**
 * Empresas e equipes dos funcionários: CRUD por grupo, vínculo do
 * funcionário, regras de exclusão e migração do texto livre antigo.
 * Roda com `npm run backend:test:integration`.
 */
describe('Empresas e equipes (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let backfill: RegistryBackfillService;
  let platformToken: string;
  let adminA: string;
  let adminB: string;
  let tecnicoA: string;
  let groupAId: string;

  const suffix = Date.now();
  const email = (label: string) => `${label}-ct-${suffix}@petsystem.local`;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());

  async function login(address: string): Promise<string> {
    const res = await http().post('/api/auth/login').send({ email: address, password: 'senha123' }).expect(200);
    return res.body.accessToken;
  }

  async function createUser(token: string, label: string, role: string, companyGroupId: string) {
    await http()
      .post('/api/users')
      .set(auth(token))
      .send({ name: label, email: email(label), password: 'senha123', role, companyGroupId })
      .expect(201);
    return login(email(label));
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const expressApp = moduleRef.createNestApplication<NestExpressApplication>();
    expressApp.useBodyParser('raw', SITE_PHOTO_BODY_PARSER);
    app = expressApp;
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleRef.get(DataSource);
    backfill = moduleRef.get(RegistryBackfillService);

    await moduleRef
      .get(UsersService)
      .create({ name: 'Root', email: email('root'), password: 'senha123', role: 'platform-admin' });
    platformToken = await login(email('root'));

    const a = await http().post('/api/company-groups').set(auth(platformToken)).send({ name: `Grupo A ${suffix}` }).expect(201);
    const b = await http().post('/api/company-groups').set(auth(platformToken)).send({ name: `Grupo B ${suffix}` }).expect(201);
    groupAId = a.body.id;
    adminA = await createUser(platformToken, 'admin-a', 'admin', a.body.id);
    adminB = await createUser(platformToken, 'admin-b', 'admin', b.body.id);
    tecnicoA = await createUser(platformToken, 'tecnico-a', 'tecnico', a.body.id);
  });

  afterAll(async () => {
    await app.close();
  });

  it('cria empresa e equipe e lista só as do próprio grupo', async () => {
    const demo = await http().post('/api/companies').set(auth(adminA)).send({ name: 'Exemplo' }).expect(201);
    expect(demo.body).toMatchObject({ name: 'Exemplo', isThirdParty: false, companyGroupId: groupAId });
    await http().post('/api/work-teams').set(auth(adminA)).send({ companyId: demo.body.id, name: 'Manutenção' }).expect(201);

    const mine = await http().get('/api/companies').set(auth(adminA)).expect(200);
    expect(mine.body.map((c: { name: string }) => c.name)).toEqual(['Exemplo']);
    const theirs = await http().get('/api/companies').set(auth(adminB)).expect(200);
    expect(theirs.body).toEqual([]);
    const teams = await http().get('/api/work-teams').set(auth(adminB)).expect(200);
    expect(teams.body).toEqual([]);
  });

  it('esconde empresa de outro grupo (404) e recusa equipe numa empresa alheia (400)', async () => {
    const [demo] = (await http().get('/api/companies').set(auth(adminA)).expect(200)).body;
    await http().patch(`/api/companies/${demo.id}`).set(auth(adminB)).send({ name: 'Invasão' }).expect(404);
    await http().delete(`/api/companies/${demo.id}`).set(auth(adminB)).expect(404);
    await http().post('/api/work-teams').set(auth(adminB)).send({ companyId: demo.id, name: 'X' }).expect(400);
  });

  it('só admin/gestor escrevem; técnico apenas lê', async () => {
    await http().get('/api/companies').set(auth(tecnicoA)).expect(200);
    await http().post('/api/companies').set(auth(tecnicoA)).send({ name: 'Nova' }).expect(403);
  });

  it('recusa nome repetido (empresa no grupo, equipe na empresa)', async () => {
    await http().post('/api/companies').set(auth(adminA)).send({ name: 'EXEMPLO' }).expect(409);
    const [demo] = (await http().get('/api/companies').set(auth(adminA)).expect(200)).body;
    await http().post('/api/work-teams').set(auth(adminA)).send({ companyId: demo.id, name: 'manutenção' }).expect(409);
    // Mesmo nome de equipe em outra empresa pode.
    const alfa = await http().post('/api/companies').set(auth(adminA)).send({ name: 'Alfa', isThirdParty: true }).expect(201);
    await http().post('/api/work-teams').set(auth(adminA)).send({ companyId: alfa.body.id, name: 'Manutenção' }).expect(201);
  });

  it('vincula o funcionário: nome e "terceiro" vêm da empresa; equipe tem de ser da empresa', async () => {
    const companies = (await http().get('/api/companies').set(auth(adminA)).expect(200)).body;
    const teams = (await http().get('/api/work-teams').set(auth(adminA)).expect(200)).body;
    const demo = companies.find((c: { name: string }) => c.name === 'Exemplo');
    const alfa = companies.find((c: { name: string }) => c.name === 'Alfa');
    const demoTeam = teams.find((t: { companyId: string }) => t.companyId === demo.id);
    const alfaTeam = teams.find((t: { companyId: string }) => t.companyId === alfa.id);

    const base = { name: 'Fulano', role: 'Mecânico', unit: 'Sede', documents: {} };
    const created = await http()
      .post('/api/team-members')
      .set(auth(adminA))
      .send({ ...base, registration: `CT-${suffix}-1`, companyId: alfa.id, teamId: alfaTeam.id })
      .expect(201);
    expect(created.body).toMatchObject({ company: 'Alfa', isThirdParty: true, companyId: alfa.id, teamId: alfaTeam.id });
    // Sem PIN nem telefone: a tela avisa que não há como assinar; o hash nunca sai.
    expect(created.body.canSign).toBe(false);
    expect(created.body).not.toHaveProperty('pinHash');

    await http()
      .post('/api/team-members')
      .set(auth(adminA))
      .send({ ...base, registration: `CT-${suffix}-2`, companyId: alfa.id, teamId: demoTeam.id })
      .expect(400);

    // Trocar de empresa solta a equipe antiga.
    const moved = await http()
      .patch(`/api/team-members/CT-${suffix}-1`)
      .set(auth(adminA))
      .send({ companyId: demo.id })
      .expect(200);
    expect(moved.body).toMatchObject({ company: 'Exemplo', isThirdParty: false, teamId: null });

    // Renomear a empresa propaga ao funcionário.
    await http().patch(`/api/companies/${demo.id}`).set(auth(adminA)).send({ name: 'Cooperativa Exemplo' }).expect(200);
    const list = await http().get('/api/team-members').set(auth(adminA)).expect(200);
    expect(list.body.find((m: { registration: string }) => m.registration === `CT-${suffix}-1`).company).toBe('Cooperativa Exemplo');
  });

  it('não exclui empresa/equipe com vínculos; exclui depois de liberar', async () => {
    const companies = (await http().get('/api/companies').set(auth(adminA)).expect(200)).body;
    const demo = companies.find((c: { name: string }) => c.name === 'Cooperativa Exemplo');
    await http().delete(`/api/companies/${demo.id}`).set(auth(adminA)).expect(409);

    const alfa = companies.find((c: { name: string }) => c.name === 'Alfa');
    const teams = (await http().get('/api/work-teams').set(auth(adminA)).expect(200)).body;
    const alfaTeam = teams.find((t: { companyId: string }) => t.companyId === alfa.id);
    await http().delete(`/api/companies/${alfa.id}`).set(auth(adminA)).expect(409);
    await http().delete(`/api/work-teams/${alfaTeam.id}`).set(auth(adminA)).expect(204);
    await http().delete(`/api/companies/${alfa.id}`).set(auth(adminA)).expect(204);
  });

  it('migra o texto livre antigo ("Empresa · Equipe") para empresas e equipes', async () => {
    await dataSource.query(
      `INSERT INTO team_members (id, registration, name, role, company, unit, company_group_id, is_third_party, documents)
       VALUES (gen_random_uuid(), $1, 'Legado', 'Op', 'Cooperativa X · Armazéns', 'Sede', $2, false, '{}')`,
      [`CT-${suffix}-LEG`, groupAId],
    );
    await backfill.run();
    await backfill.run(); // idempotente

    const companies = (await http().get('/api/companies').set(auth(adminA)).expect(200)).body;
    expect(companies.filter((c: { name: string }) => c.name === 'Cooperativa X')).toHaveLength(1);
    const teams = (await http().get('/api/work-teams').set(auth(adminA)).expect(200)).body;
    expect(teams.some((t: { name: string }) => t.name === 'Armazéns')).toBe(true);
    const member = (await http().get('/api/team-members').set(auth(adminA)).expect(200)).body.find(
      (m: { registration: string }) => m.registration === `CT-${suffix}-LEG`,
    );
    expect(member).toMatchObject({ company: 'Cooperativa X' });
    expect(member.companyId).toBeTruthy();
    expect(member.teamId).toBeTruthy();
  });

  it('bloqueia excluir o grupo enquanto houver empresas cadastradas', async () => {
    await http().delete(`/api/company-groups/${groupAId}`).set(auth(platformToken)).expect(409);
  });
});
