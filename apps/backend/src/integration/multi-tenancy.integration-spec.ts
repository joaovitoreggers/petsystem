import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import sharp from 'sharp';
import request from 'supertest';
import { AppModule } from '../app/app.module';
import { SITE_PHOTO_BODY_PARSER } from '../app/work-permits/site-photo';
import { UsersService } from '../app/users/users.service';
import { LOGIN_FREE_FAILURES } from '../app/auth/login-throttle';
import { signedClosing, signedOpening } from './signed-permit';

/**
 * Teste de integração de verdade: sobe o AppModule inteiro (guards,
 * controllers, services, repositórios) contra um Postgres real e dedicado
 * (ver jest.integration.config.cts / setup-test-database.ts), e bate nas
 * rotas por HTTP via supertest — exatamente como a verificação manual feita
 * por curl durante o desenvolvimento da multi-tenancy, só que automatizada
 * e repetível.
 *
 * Roda com `npm run backend:test:integration` (precisa do Postgres do
 * docker compose de pé em localhost:55432 — `docker compose up -d db`).
 */
describe('Multi-tenancy (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let platformAdminToken: string;

  const uniqueSuffix = Date.now();
  const email = (label: string) => `${label}-${uniqueSuffix}@petsystem.local`;

  async function login(emailAddr: string, password = 'senha123') {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: emailAddr, password })
      .expect(200);
    return res.body as { accessToken: string; user: Record<string, unknown> };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const expressApp = moduleRef.createNestApplication<NestExpressApplication>();
    expressApp.useBodyParser('raw', SITE_PHOTO_BODY_PARSER);
    app = expressApp;
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    dataSource = moduleRef.get(DataSource);
    // Banco de teste dedicado (petsystem_test) — zera de propósito para
    // cada execução ser determinística, independente do que sobrou de uma
    // rodada anterior.
    await dataSource.query(
      'TRUNCATE TABLE work_permit_signatures, evacuation_alerts, companies, work_teams, team_members, work_permits, employees, access_events, users, branches, company_groups RESTART IDENTITY CASCADE',
    );

    const usersService = moduleRef.get(UsersService);
    await usersService.create({
      name: 'Root Platform',
      email: email('platform-admin'),
      password: 'senha123',
      role: 'platform-admin',
    });

    const loginResult = await login(email('platform-admin'));
    platformAdminToken = loginResult.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('autenticação e guards', () => {
    it('rejects login with a wrong password', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: email('platform-admin'), password: 'senha-errada' })
        .expect(401);
    });

    it('issues a JWT whose claims match the authenticated user (platform-admin has no group)', async () => {
      const result = await login(email('platform-admin'));
      expect(result.user).toMatchObject({ role: 'platform-admin', companyGroupId: null, branchId: null });
    });

    it('rejects GET /work-permits without a token', async () => {
      await request(app.getHttpServer()).get('/api/work-permits').expect(401);
    });

    it('rejects GET /team-members without a token', async () => {
      await request(app.getHttpServer()).get('/api/team-members').expect(401);
    });

    it('rejects GET /company-groups without a token', async () => {
      await request(app.getHttpServer()).get('/api/company-groups').expect(401);
    });

    it('rejects a non-platform-admin trying to create a company group', async () => {
      const groupRes = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: `Guard Test Group ${uniqueSuffix}` })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({
          name: 'Mero Tecnico',
          email: email('guard-tecnico'),
          password: 'senha123',
          role: 'tecnico',
          companyGroupId: groupRes.body.id,
        })
        .expect(201);
      const tecnicoLogin = await login(email('guard-tecnico'));

      await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${tecnicoLogin.accessToken}`)
        .send({ name: 'Should Not Be Created' })
        .expect(403);
    });
  });

  describe('isolamento entre tenants', () => {
    let groupA: { id: string; name: string };
    let groupB: { id: string; name: string };
    let branchA1: { id: string; name: string };
    let branchA2: { id: string; name: string };
    let adminAToken: string;
    let userB_Token: string;

    beforeAll(async () => {
      const groupARes = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: `Tenant A ${uniqueSuffix}` })
        .expect(201);
      groupA = groupARes.body;

      const groupBRes = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: `Tenant B ${uniqueSuffix}` })
        .expect(201);
      groupB = groupBRes.body;

      const branchA1Res = await request(app.getHttpServer())
        .post(`/api/company-groups/${groupA.id}/branches`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: 'Matelândia' })
        .expect(201);
      branchA1 = branchA1Res.body;

      const branchA2Res = await request(app.getHttpServer())
        .post(`/api/company-groups/${groupA.id}/branches`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: 'Medianeira' })
        .expect(201);
      branchA2 = branchA2Res.body;

      await request(app.getHttpServer())
        .post(`/api/company-groups/${groupB.id}/branches`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: 'Sede B' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({
          name: 'Admin Tenant A',
          email: email('admin-a'),
          password: 'senha123',
          role: 'admin',
          companyGroupId: groupA.id,
        })
        .expect(201);
      adminAToken = (await login(email('admin-a'))).accessToken;

      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({
          name: 'User Tenant B',
          email: email('user-b'),
          password: 'senha123',
          role: 'gestor',
          companyGroupId: groupB.id,
        })
        .expect(201);
      userB_Token = (await login(email('user-b'))).accessToken;

      // Duas PETs e dois funcionários no grupo A, em filiais diferentes —
      // a base para os testes de isolamento por grupo e por filial abaixo.
      await request(app.getHttpServer())
        .post('/api/team-members')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          registration: `TA-${uniqueSuffix}-1`,
          name: 'Funcionário Matelândia',
          role: 'Técnico',
          company: 'Tenant A',
          unit: 'Matelândia',
          documents: {},
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/team-members')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          registration: `TA-${uniqueSuffix}-2`,
          name: 'Funcionário Medianeira',
          role: 'Técnico',
          company: 'Tenant A',
          unit: 'Medianeira',
          documents: {},
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/work-permits')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send(await signedOpening(dataSource, groupA.id, {
          areas: ['confinado'],
          location: 'Silo 1',
          unit: 'Matelândia',
          teamSize: 2,
          date: '2026-09-10',
          start: '09:00',
          technician: 'Admin Tenant A',
        }))
        .expect(201);
    });

    it('resolves branchId automatically by matching unit against the branches in the caller group', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/team-members')
        .set('Authorization', `Bearer ${adminAToken}`)
        .expect(200);

      const matelandia = res.body.find((m: { unit: string }) => m.unit === 'Matelândia');
      const medianeira = res.body.find((m: { unit: string }) => m.unit === 'Medianeira');
      expect(matelandia.branchId).toBe(branchA1.id);
      expect(medianeira.branchId).toBe(branchA2.id);
    });

    it('lets tenant A see its own team-members and work-permits', async () => {
      const members = await request(app.getHttpServer())
        .get('/api/team-members')
        .set('Authorization', `Bearer ${adminAToken}`)
        .expect(200);
      // Sem contar a equipe apta que signedOpening() grava para emitir a PET.
      expect(members.body.filter((m: { company: string }) => m.company !== 'Teste')).toHaveLength(2);

      const permits = await request(app.getHttpServer())
        .get('/api/work-permits')
        .set('Authorization', `Bearer ${adminAToken}`)
        .expect(200);
      expect(permits.body).toHaveLength(1);
    });

    it('hides tenant A data completely from a tenant B session', async () => {
      const members = await request(app.getHttpServer())
        .get('/api/team-members')
        .set('Authorization', `Bearer ${userB_Token}`)
        .expect(200);
      expect(members.body).toEqual([]);

      const permits = await request(app.getHttpServer())
        .get('/api/work-permits')
        .set('Authorization', `Bearer ${userB_Token}`)
        .expect(200);
      expect(permits.body).toEqual([]);

      const users = await request(app.getHttpServer())
        .get('/api/users')
        .set('Authorization', `Bearer ${userB_Token}`)
        .expect(200);
      expect(users.body.every((u: { companyGroupId: string }) => u.companyGroupId === groupB.id)).toBe(
        true,
      );
    });

    it('lets platform-admin see data from every tenant', async () => {
      const members = await request(app.getHttpServer())
        .get('/api/team-members')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .expect(200);
      expect(members.body.length).toBeGreaterThanOrEqual(2);
    });

    it('rejects tenant B managing tenant A branches (different group, not platform-admin)', async () => {
      await request(app.getHttpServer())
        .get(`/api/company-groups/${groupA.id}/branches`)
        .set('Authorization', `Bearer ${userB_Token}`)
        .expect(403);
    });

    describe('restrição por filial dentro do mesmo grupo', () => {
      let branchRestrictedToken: string;

      beforeAll(async () => {
        await request(app.getHttpServer())
          .post('/api/users')
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({
            name: 'Tecnico Só Matelândia',
            email: email('branch-restricted'),
            password: 'senha123',
            role: 'tecnico',
            branchId: branchA1.id,
          })
          .expect(201);
        branchRestrictedToken = (await login(email('branch-restricted'))).accessToken;
      });

      it('only sees team-members from its own branch, not the sibling branch in the same group', async () => {
        const res = await request(app.getHttpServer())
          .get('/api/team-members')
          .set('Authorization', `Bearer ${branchRestrictedToken}`)
          .expect(200);

        expect(res.body).toHaveLength(1);
        expect(res.body[0].unit).toBe('Matelândia');
      });

      it('only sees work-permits from its own branch', async () => {
        const res = await request(app.getHttpServer())
          .get('/api/work-permits')
          .set('Authorization', `Bearer ${branchRestrictedToken}`)
          .expect(200);

        expect(res.body).toHaveLength(1);
        expect(res.body[0].unit).toBe('Matelândia');
      });
    });

    describe('proteção de escrita entre tenants (PATCH/DELETE)', () => {
      // Um cadastro isolado nesta suíte — os outros testes acima não podem
      // ficar sujeitos a este aqui deletar algo que eles ainda usam.
      let writeTestRegistration: string;
      let writeTestPermitId: string;
      let writeTestUserId: string;

      beforeAll(async () => {
        writeTestRegistration = `TA-${uniqueSuffix}-write`;
        await request(app.getHttpServer())
          .post('/api/team-members')
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({
            registration: writeTestRegistration,
            name: 'Funcionário Alvo de Escrita',
            role: 'Técnico',
            company: 'Tenant A',
            unit: 'Matelândia',
            documents: {},
          })
          .expect(201);

        const permitRes = await request(app.getHttpServer())
          .post('/api/work-permits')
          .set('Authorization', `Bearer ${adminAToken}`)
          .send(await signedOpening(dataSource, groupA.id, {
            areas: ['confinado'],
            location: 'Silo alvo de escrita',
            unit: 'Matelândia',
            teamSize: 1,
            date: '2026-09-10',
            start: '10:00',
            technician: 'Admin Tenant A',
          }))
          .expect(201);
        writeTestPermitId = permitRes.body.id;

        const userRes = await request(app.getHttpServer())
          .post('/api/users')
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({
            name: 'Usuário Alvo de Escrita',
            email: email('write-target'),
            password: 'senha123',
            role: 'tecnico',
          })
          .expect(201);
        writeTestUserId = userRes.body.id;
      });

      it('rejects tenant B editing/deleting a tenant A team member, as if it did not exist', async () => {
        await request(app.getHttpServer())
          .patch(`/api/team-members/${writeTestRegistration}`)
          .set('Authorization', `Bearer ${userB_Token}`)
          .send({ role: 'Hackeado' })
          .expect(404);

        await request(app.getHttpServer())
          .delete(`/api/team-members/${writeTestRegistration}`)
          .set('Authorization', `Bearer ${userB_Token}`)
          .expect(404);

        // Continua lá, do jeito que estava — nada foi de fato alterado.
        const res = await request(app.getHttpServer())
          .get('/api/team-members')
          .set('Authorization', `Bearer ${adminAToken}`)
          .expect(200);
        const stillThere = res.body.find(
          (m: { registration: string }) => m.registration === writeTestRegistration,
        );
        expect(stillThere?.role).toBe('Técnico');
      });

      it('rejects tenant B closing or adding a reading to a tenant A PET, as if it did not exist', async () => {
        await request(app.getHttpServer())
          .patch(`/api/work-permits/${writeTestPermitId}/close`)
          .set('Authorization', `Bearer ${userB_Token}`)
          .send({ end: '11:00', durationMinutes: 60, signatureIds: ['00000000-0000-0000-0000-000000000000'] })
          .expect(404);

        await request(app.getHttpServer())
          .patch(`/api/work-permits/${writeTestPermitId}/reading`)
          .set('Authorization', `Bearer ${userB_Token}`)
          .send({ gas: { o2: 20.9, co: 0, h2s: 0, lel: 0 } })
          .expect(404);

        await request(app.getHttpServer())
          .get(`/api/work-permits/${writeTestPermitId}`)
          .set('Authorization', `Bearer ${userB_Token}`)
          .expect(404);
      });

      it('rejects tenant B editing/deleting a tenant A user, as if it did not exist', async () => {
        await request(app.getHttpServer())
          .patch(`/api/users/${writeTestUserId}`)
          .set('Authorization', `Bearer ${userB_Token}`)
          .send({ name: 'Hackeado' })
          .expect(404);

        await request(app.getHttpServer())
          .delete(`/api/users/${writeTestUserId}`)
          .set('Authorization', `Bearer ${userB_Token}`)
          .expect(404);
      });

      it('still lets tenant A itself edit/close its own records normally', async () => {
        await request(app.getHttpServer())
          .patch(`/api/team-members/${writeTestRegistration}`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({ role: 'Técnico Sênior' })
          .expect(200);

        await request(app.getHttpServer())
          .patch(`/api/work-permits/${writeTestPermitId}/close`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({ end: '11:00', durationMinutes: 60 })
          .expect(400);
        const closing = await signedClosing(dataSource, groupA.id, writeTestPermitId, {
          end: '11:00',
          durationMinutes: 60,
        });
        await request(app.getHttpServer())
          .patch(`/api/work-permits/${writeTestPermitId}/close`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send(closing)
          .expect(200);
        // Encerrada uma vez, não se reescreve.
        await request(app.getHttpServer())
          .patch(`/api/work-permits/${writeTestPermitId}/close`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send(closing)
          .expect(409);
      });
    });

    it('permite a mesma matrícula em dois grupos, mas não duas vezes no mesmo grupo', async () => {
      const registration = `MESMA-${uniqueSuffix}`;
      const payload = {
        registration,
        name: 'Funcionário Homônimo',
        role: 'Técnico',
        company: 'Empresa',
        unit: 'Matriz',
        documents: {},
      };

      await request(app.getHttpServer())
        .post('/api/team-members')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send(payload)
        .expect(201);
      await request(app.getHttpServer())
        .post('/api/team-members')
        .set('Authorization', `Bearer ${userB_Token}`)
        .send(payload)
        .expect(201);
      await request(app.getHttpServer())
        .post('/api/team-members')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send(payload)
        .expect(409);

      for (const token of [adminAToken, userB_Token]) {
        const list = await request(app.getHttpServer())
          .get('/api/team-members')
          .set('Authorization', `Bearer ${token}`)
          .expect(200);
        expect(list.body.filter((m: { registration: string }) => m.registration === registration)).toHaveLength(1);
      }
    });

    describe('foto do local da PET', () => {
      let jpeg: Buffer;
      let photoPermitId: string;

      beforeAll(async () => {
        // Foto de verdade, com metadados de aparelho e de localização.
        jpeg = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#336699' } })
          .withExif({ IFD0: { Make: 'Aparelho' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '25/1 15/1 0/1' } })
          .jpeg()
          .toBuffer();
        const res = await request(app.getHttpServer())
          .post('/api/work-permits')
          .set('Authorization', `Bearer ${adminAToken}`)
          .send(await signedOpening(dataSource, groupA.id, {
            areas: ['altura'],
            location: 'Silo da foto',
            unit: 'Matelândia',
            teamSize: 1,
            date: '2026-09-10',
            start: '11:00',
            technician: 'Admin Tenant A',
          }))
          .expect(201);
        photoPermitId = res.body.id;
      });

      it('guarda a foto sem metadados e reduzida, sem vazar o binário no JSON da PET', async () => {
        const put = await request(app.getHttpServer())
          .put(`/api/work-permits/${photoPermitId}/photo`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .set('Content-Type', 'image/jpeg')
          .send(jpeg)
          .expect(200);
        expect(put.body.photoMime).toBe('image/jpeg');
        expect(put.body).not.toHaveProperty('photoData');

        const get = await request(app.getHttpServer())
          .get(`/api/work-permits/${photoPermitId}/photo`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .expect(200)
          .expect('Content-Type', /image\/jpeg/)
          .buffer(true)
          .parse((res, cb) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => cb(null, Buffer.concat(chunks)));
          });
        const stored = await sharp(get.body as Buffer).metadata();
        expect(stored.exif).toBeUndefined();
        expect([stored.width, stored.height]).toEqual([2048, 1024]);

        const one = await request(app.getHttpServer())
          .get(`/api/work-permits/${photoPermitId}`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .expect(200);
        expect(one.body.photoMime).toBe('image/jpeg');
        expect(one.body).not.toHaveProperty('photoData');
      });

      it('recusa arquivo que não é imagem, mesmo declarado como imagem, e corpo sem imagem', async () => {
        await request(app.getHttpServer())
          .put(`/api/work-permits/${photoPermitId}/photo`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .set('Content-Type', 'image/png')
          .send(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))
          .expect(400);
        await request(app.getHttpServer())
          .put(`/api/work-permits/${photoPermitId}/photo`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({ foto: 'texto' })
          .expect(400);
      });

      it('isola a foto entre tenants e exige login', async () => {
        await request(app.getHttpServer()).get(`/api/work-permits/${photoPermitId}/photo`).expect(401);
        await request(app.getHttpServer())
          .get(`/api/work-permits/${photoPermitId}/photo`)
          .set('Authorization', `Bearer ${userB_Token}`)
          .expect(404);
        await request(app.getHttpServer())
          .put(`/api/work-permits/${photoPermitId}/photo`)
          .set('Authorization', `Bearer ${userB_Token}`)
          .set('Content-Type', 'image/jpeg')
          .send(jpeg)
          .expect(404);
      });

      it('responde 404 para PET sem foto e 409 ao mexer numa PET encerrada', async () => {
        const semFoto = await request(app.getHttpServer())
          .post('/api/work-permits')
          .set('Authorization', `Bearer ${adminAToken}`)
          .send(await signedOpening(dataSource, groupA.id, {
            areas: ['altura'],
            location: 'Silo sem foto',
            unit: 'Matelândia',
            teamSize: 1,
            date: '2026-09-10',
            start: '11:30',
            technician: 'Admin Tenant A',
          }))
          .expect(201);
        await request(app.getHttpServer())
          .get(`/api/work-permits/${semFoto.body.id}/photo`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .expect(404);

        await request(app.getHttpServer())
          .patch(`/api/work-permits/${semFoto.body.id}/close`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send(await signedClosing(dataSource, groupA.id, semFoto.body.id, { end: '12:00', durationMinutes: 30 }))
          .expect(200);
        await request(app.getHttpServer())
          .put(`/api/work-permits/${semFoto.body.id}/photo`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .set('Content-Type', 'image/jpeg')
          .send(jpeg)
          .expect(409);
      });
    });
  });

  describe('regressão: limpar a filial de um usuário via PATCH /users/:id', () => {
    let groupId: string;
    let branchId: string;
    let adminToken: string;
    let targetUserId: string;

    beforeAll(async () => {
      const groupRes = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: `Regression Group ${uniqueSuffix}` })
        .expect(201);
      groupId = groupRes.body.id;

      const branchRes = await request(app.getHttpServer())
        .post(`/api/company-groups/${groupId}/branches`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: 'Filial Única' })
        .expect(201);
      branchId = branchRes.body.id;

      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({
          name: 'Admin Regressão',
          email: email('regression-admin'),
          password: 'senha123',
          role: 'admin',
          companyGroupId: groupId,
        })
        .expect(201);
      adminToken = (await login(email('regression-admin'))).accessToken;

      const userRes = await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Usuário Alvo',
          email: email('regression-target'),
          password: 'senha123',
          role: 'tecnico',
          branchId,
        })
        .expect(201);
      targetUserId = userRes.body.id;
      expect(userRes.body.branchId).toBe(branchId);
    });

    it('omitting branchId in a PATCH leaves the current branch unchanged', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/users/${targetUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Usuário Alvo (renomeado)' })
        .expect(200);

      expect(res.body.branchId).toBe(branchId);
    });

    it('sending an explicit null for branchId clears it back to "whole group"', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/users/${targetUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ branchId: null })
        .expect(200);

      expect(res.body.branchId).toBeNull();
    });
  });

  describe('Employees e QR do crachá (isolamento entre tenants)', () => {
    let groupA: { id: string };
    let groupB: { id: string };
    let adminAToken: string;
    let userB_Token: string;
    let employeeAId: string;

    beforeAll(async () => {
      const groupARes = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: `Employees Tenant A ${uniqueSuffix}` })
        .expect(201);
      groupA = groupARes.body;

      const groupBRes = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: `Employees Tenant B ${uniqueSuffix}` })
        .expect(201);
      groupB = groupBRes.body;

      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({
          name: 'Admin Employees A',
          email: email('employees-admin-a'),
          password: 'senha123',
          role: 'admin',
          companyGroupId: groupA.id,
        })
        .expect(201);
      adminAToken = (await login(email('employees-admin-a'))).accessToken;

      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({
          name: 'User Employees B',
          email: email('employees-user-b'),
          password: 'senha123',
          role: 'porteiro',
          companyGroupId: groupB.id,
        })
        .expect(201);
      userB_Token = (await login(email('employees-user-b'))).accessToken;

      const employeeRes = await request(app.getHttpServer())
        .post('/api/employees')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ name: 'Funcionário Crachá A', role: 'tecnico', canAccessRiskAreas: true })
        .expect(201);
      employeeAId = employeeRes.body.id;
    });

    it('creates the employee already scoped to the caller company group', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/employees/${employeeAId}`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .expect(200);
      expect(res.body.companyGroupId).toBe(groupA.id);
    });

    it('hides the employee from a different tenant on every read/write route', async () => {
      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({
          name: 'Admin Employees B',
          email: email('employees-admin-b'),
          password: 'senha123',
          role: 'admin',
          companyGroupId: groupB.id,
        })
        .expect(201);
      const adminBToken = (await login(email('employees-admin-b'))).accessToken;

      await request(app.getHttpServer())
        .get(`/api/employees/${employeeAId}`)
        .set('Authorization', `Bearer ${adminBToken}`)
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/api/employees/${employeeAId}`)
        .set('Authorization', `Bearer ${adminBToken}`)
        .send({ name: 'Hackeado' })
        .expect(404);

      const list = await request(app.getHttpServer())
        .get('/api/employees')
        .set('Authorization', `Bearer ${adminBToken}`)
        .expect(200);
      expect(list.body.find((e: { id: string }) => e.id === employeeAId)).toBeUndefined();

      // Porteiro não lista nem consulta a ficha: só valida o crachá.
      await request(app.getHttpServer())
        .get('/api/employees')
        .set('Authorization', `Bearer ${userB_Token}`)
        .expect(403);
    });

    it('treats a QR badge from a different tenant as invalid, without leaking that it exists', async () => {
      const attemptRes = await request(app.getHttpServer())
        .post('/api/qr-validation/attempts')
        .set('Authorization', `Bearer ${userB_Token}`)
        .expect(201);
      const attemptId = attemptRes.body.id;

      await request(app.getHttpServer())
        .post(`/api/qr-validation/attempts/${attemptId}/detection`)
        .set('Authorization', `Bearer ${userB_Token}`)
        .send({ personCount: 1 })
        .expect(201);

      const readRes = await request(app.getHttpServer())
        .post(`/api/qr-validation/attempts/${attemptId}/reads`)
        .set('Authorization', `Bearer ${userB_Token}`)
        .send({ qrCode: employeeAId })
        .expect(201);

      const read = readRes.body.reads[0];
      expect(read.result).toBe('INVALID_QR');
      expect(read.employeeId).toBeNull();
    });

    it('validates the same QR badge normally from within its own tenant', async () => {
      const attemptRes = await request(app.getHttpServer())
        .post('/api/qr-validation/attempts')
        .set('Authorization', `Bearer ${adminAToken}`)
        .expect(201);
      const attemptId = attemptRes.body.id;

      await request(app.getHttpServer())
        .post(`/api/qr-validation/attempts/${attemptId}/detection`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ personCount: 1 })
        .expect(201);

      const readRes = await request(app.getHttpServer())
        .post(`/api/qr-validation/attempts/${attemptId}/reads`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ qrCode: employeeAId })
        .expect(201);

      expect(readRes.body.reads[0].result).toBe('AUTHORIZED');
    });

    it('keeps an access attempt to whoever opened it and stamps the event with their company', async () => {
      const attemptId = (
        await request(app.getHttpServer())
          .post('/api/qr-validation/attempts')
          .set('Authorization', `Bearer ${adminAToken}`)
          .expect(201)
      ).body.id;

      for (const intruder of [userB_Token, platformAdminToken]) {
        await request(app.getHttpServer())
          .get(`/api/qr-validation/attempts/${attemptId}`)
          .set('Authorization', `Bearer ${intruder}`)
          .expect(404);
        await request(app.getHttpServer())
          .post(`/api/qr-validation/attempts/${attemptId}/detection`)
          .set('Authorization', `Bearer ${intruder}`)
          .send({ personCount: 1 })
          .expect(404);
        await request(app.getHttpServer())
          .post(`/api/qr-validation/attempts/${attemptId}/reads`)
          .set('Authorization', `Bearer ${intruder}`)
          .send({ qrCode: employeeAId })
          .expect(404);
      }

      await request(app.getHttpServer())
        .post(`/api/qr-validation/attempts/${attemptId}/detection`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ personCount: 1 })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/qr-validation/attempts/${attemptId}/reads`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ qrCode: employeeAId })
        .expect(201);
      await request(app.getHttpServer())
        .get(`/api/qr-validation/attempts/${attemptId}`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .expect(200);

      const [event] = await dataSource.query('SELECT company_group_id FROM access_events ORDER BY id DESC LIMIT 1');
      expect(event.company_group_id).toBe(groupA.id);
    });
  });

  describe('PetAnalysis exige login', () => {
    it('rejects POST /pet-analysis without a token', async () => {
      await request(app.getHttpServer()).post('/api/pet-analysis').expect(401);
    });
  });

  describe('login devolve os nomes de exibição do tenant', () => {
    it('includes companyGroupName and branchName for a branch-restricted session', async () => {
      const groupRes = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: `Login Names Group ${uniqueSuffix}` })
        .expect(201);
      const branchRes = await request(app.getHttpServer())
        .post(`/api/company-groups/${groupRes.body.id}/branches`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: 'Sede Login Names' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({
          name: 'Login Names User',
          email: email('login-names'),
          password: 'senha123',
          role: 'tecnico',
          companyGroupId: groupRes.body.id,
          branchId: branchRes.body.id,
        })
        .expect(201);

      const result = await login(email('login-names'));

      expect(result.user.companyGroupName).toBe(groupRes.body.name);
      expect(result.user.branchName).toBe('Sede Login Names');
    });

    it('resolves both names to null for platform-admin', async () => {
      const result = await login(email('platform-admin'));

      expect(result.user.companyGroupName).toBeNull();
      expect(result.user.branchName).toBeNull();
    });
  });

  describe('gerenciar grupos e filiais — renomear e excluir', () => {
    let managedGroup: { id: string; name: string };
    let managedBranch: { id: string; name: string };
    let managedAdminToken: string;

    beforeAll(async () => {
      const groupRes = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: `Managed Group ${uniqueSuffix}` })
        .expect(201);
      managedGroup = groupRes.body;

      const branchRes = await request(app.getHttpServer())
        .post(`/api/company-groups/${managedGroup.id}/branches`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: 'Filial Gerenciada' })
        .expect(201);
      managedBranch = branchRes.body;

      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({
          name: 'Admin Managed',
          email: email('managed-admin'),
          password: 'senha123',
          role: 'admin',
          companyGroupId: managedGroup.id,
        })
        .expect(201);
      managedAdminToken = (await login(email('managed-admin'))).accessToken;
    });

    it('lets a plain tecnico session read the branch list of their own group (relaxed access)', async () => {
      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${managedAdminToken}`)
        .send({
          name: 'Tecnico Managed',
          email: email('managed-tecnico'),
          password: 'senha123',
          role: 'tecnico',
        })
        .expect(201);
      const tecnicoToken = (await login(email('managed-tecnico'))).accessToken;

      const res = await request(app.getHttpServer())
        .get(`/api/company-groups/${managedGroup.id}/branches`)
        .set('Authorization', `Bearer ${tecnicoToken}`)
        .expect(200);

      expect(res.body.some((b: { id: string }) => b.id === managedBranch.id)).toBe(true);
    });

    it('lets platform-admin rename the group and admin of the group rename the branch', async () => {
      const groupRes = await request(app.getHttpServer())
        .patch(`/api/company-groups/${managedGroup.id}`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: 'Managed Group (renomeado)' })
        .expect(200);
      expect(groupRes.body.name).toBe('Managed Group (renomeado)');

      const branchRes = await request(app.getHttpServer())
        .patch(`/api/company-groups/${managedGroup.id}/branches/${managedBranch.id}`)
        .set('Authorization', `Bearer ${managedAdminToken}`)
        .send({ name: 'Filial Gerenciada (renomeada)' })
        .expect(200);
      expect(branchRes.body.name).toBe('Filial Gerenciada (renomeada)');
    });

    it('blocks deleting the branch while it still has a user linked to it', async () => {
      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${managedAdminToken}`)
        .send({
          name: 'Usuário Vinculado',
          email: email('branch-blocker'),
          password: 'senha123',
          role: 'tecnico',
          branchId: managedBranch.id,
        })
        .expect(201);

      await request(app.getHttpServer())
        .delete(`/api/company-groups/${managedGroup.id}/branches/${managedBranch.id}`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .expect(409);
    });

    it('blocks deleting the group while it still has a branch', async () => {
      await request(app.getHttpServer())
        .delete(`/api/company-groups/${managedGroup.id}`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .expect(409);
    });

    it('rejects a gestor trying to rename or delete a branch (needs admin)', async () => {
      await request(app.getHttpServer())
        .post('/api/users')
        .set('Authorization', `Bearer ${managedAdminToken}`)
        .send({
          name: 'Gestor Managed',
          email: email('managed-gestor'),
          password: 'senha123',
          role: 'gestor',
        })
        .expect(201);
      const gestorToken = (await login(email('managed-gestor'))).accessToken;

      await request(app.getHttpServer())
        .patch(`/api/company-groups/${managedGroup.id}/branches/${managedBranch.id}`)
        .set('Authorization', `Bearer ${gestorToken}`)
        .send({ name: 'Não deveria funcionar' })
        .expect(403);

      await request(app.getHttpServer())
        .delete(`/api/company-groups/${managedGroup.id}/branches/${managedBranch.id}`)
        .set('Authorization', `Bearer ${gestorToken}`)
        .expect(403);
    });

    it('deletes an empty branch and then an empty group once nothing references them', async () => {
      const emptyGroupRes = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: `Empty Group ${uniqueSuffix}` })
        .expect(201);
      const emptyBranchRes = await request(app.getHttpServer())
        .post(`/api/company-groups/${emptyGroupRes.body.id}/branches`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ name: 'Filial Vazia' })
        .expect(201);

      await request(app.getHttpServer())
        .delete(`/api/company-groups/${emptyGroupRes.body.id}/branches/${emptyBranchRes.body.id}`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .expect(204);

      await request(app.getHttpServer())
        .delete(`/api/company-groups/${emptyGroupRes.body.id}`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .expect(204);

      await request(app.getHttpServer())
        .get(`/api/company-groups/${emptyGroupRes.body.id}/branches`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .expect(404);
    });
  });

  describe('endurecimento: hierarquia de papéis, sessão e nomes', () => {
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    async function createGroup(name: string) {
      const res = await request(app.getHttpServer())
        .post('/api/company-groups')
        .set(auth(platformAdminToken))
        .send({ name })
        .expect(201);
      return res.body.id as string;
    }

    async function createUser(label: string, role: string, companyGroupId: string, branchId?: string) {
      const res = await request(app.getHttpServer())
        .post('/api/users')
        .set(auth(platformAdminToken))
        .send({ name: label, email: email(label), password: 'senha123', role, companyGroupId, branchId })
        .expect(201);
      return res.body.id as string;
    }

    it('a gestor cannot create a platform-admin nor an admin', async () => {
      const groupId = await createGroup(`Hier ${uniqueSuffix}`);
      await createUser('hier-gestor', 'gestor', groupId);
      const { accessToken } = await login(email('hier-gestor'));

      for (const role of ['platform-admin', 'admin']) {
        await request(app.getHttpServer())
          .post('/api/users')
          .set(auth(accessToken))
          .send({ name: 'Intruso', email: email(`intruso-${role}`), password: 'senha123', role })
          .expect(403);
      }
    });

    it('a gestor cannot edit or delete an admin of the same group', async () => {
      const groupId = await createGroup(`Hier2 ${uniqueSuffix}`);
      const adminId = await createUser('hier2-admin', 'admin', groupId);
      await createUser('hier2-gestor', 'gestor', groupId);
      const { accessToken } = await login(email('hier2-gestor'));

      await request(app.getHttpServer())
        .patch(`/api/users/${adminId}`)
        .set(auth(accessToken))
        .send({ password: 'trocada123' })
        .expect(403);
      await request(app.getHttpServer()).delete(`/api/users/${adminId}`).set(auth(accessToken)).expect(403);
    });

    it('rejects a user branch that belongs to another group', async () => {
      const groupA = await createGroup(`BrA ${uniqueSuffix}`);
      const groupB = await createGroup(`BrB ${uniqueSuffix}`);
      const branch = await request(app.getHttpServer())
        .post(`/api/company-groups/${groupB}/branches`)
        .set(auth(platformAdminToken))
        .send({ name: 'Filial B' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/users')
        .set(auth(platformAdminToken))
        .send({
          name: 'x',
          email: email('cross-branch'),
          password: 'senha123',
          role: 'tecnico',
          companyGroupId: groupA,
          branchId: branch.body.id,
        })
        .expect(400);
    });

    it('invalidates the token of a deleted user immediately (cache is invalidated on delete)', async () => {
      const groupId = await createGroup(`Del ${uniqueSuffix}`);
      const userId = await createUser('del-user', 'tecnico', groupId);
      const { accessToken } = await login(email('del-user'));
      await request(app.getHttpServer()).get('/api/work-permits').set(auth(accessToken)).expect(200);

      await request(app.getHttpServer()).delete(`/api/users/${userId}`).set(auth(platformAdminToken)).expect(204);

      await request(app.getHttpServer()).get('/api/work-permits').set(auth(accessToken)).expect(401);
    });

    it('rejects duplicate group names and duplicate branch names in a group', async () => {
      const name = `Dup ${uniqueSuffix}`;
      const groupId = await createGroup(name);
      await request(app.getHttpServer())
        .post('/api/company-groups')
        .set(auth(platformAdminToken))
        .send({ name: name.toUpperCase() })
        .expect(409);

      await request(app.getHttpServer())
        .post(`/api/company-groups/${groupId}/branches`)
        .set(auth(platformAdminToken))
        .send({ name: 'Matriz' })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/company-groups/${groupId}/branches`)
        .set(auth(platformAdminToken))
        .send({ name: 'matriz' })
        .expect(409);
    });

    it('refuses to trigger an evacuation without a company group (platform-admin)', async () => {
      await request(app.getHttpServer()).post('/api/evacuation/trigger').set(auth(platformAdminToken)).send({}).expect(400);
    });
  });
});

describe('Segurança (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let root: string;
  const suffix = `${Date.now()}-sec`;
  const email = (label: string) => `${label}-${suffix}@petsystem.local`;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());

  async function login(address: string, password = 'senha123') {
    const res = await http().post('/api/auth/login').send({ email: address, password }).expect(200);
    return res.body.accessToken as string;
  }

  async function createGroup(label: string) {
    const res = await http().post('/api/company-groups').set(auth(root)).send({ name: `${label} ${suffix}` }).expect(201);
    return res.body.id as string;
  }

  async function createUser(label: string, role: string, companyGroupId: string) {
    const res = await http()
      .post('/api/users')
      .set(auth(root))
      .send({ name: label, email: email(label), password: 'senha123', role, companyGroupId })
      .expect(201);
    return res.body.id as string;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleRef.get(DataSource);
    await moduleRef
      .get(UsersService)
      .create({ name: 'Root', email: email('root'), password: 'senha123', role: 'platform-admin' });
    root = await login(email('root'));
  });

  afterAll(async () => {
    await app.close();
  });

  it('o técnico só define PIN com o código do funcionário; gestor, por exceção justificada', async () => {
    const group = await createGroup('Grupo PIN');
    await createUser('pin-gestor', 'gestor', group);
    await createUser('pin-tecnico', 'tecnico', group);
    const gestor = await login(email('pin-gestor'));
    const tecnico = await login(email('pin-tecnico'));
    const registration = `PIN-${suffix}`;
    await http()
      .post('/api/team-members')
      .set(auth(gestor))
      .send({ registration, name: 'Executante', role: 'Mecânico', company: 'X', unit: 'Y', documents: {}, phone: '+5545999990042' })
      .expect(201);
    const pinUrl = `/api/team-members/${registration}/pin`;

    await http().patch(pinUrl).set(auth(tecnico)).send({ pin: '1234', reason: 'sem celular no momento' }).expect(403);
    await http().patch(pinUrl).set(auth(gestor)).send({ pin: '1234' }).expect(400);

    const sent = await http().post(`${pinUrl}/code`).set(auth(tecnico)).send({ channel: 'sms' }).expect(200);
    await http().patch(pinUrl).set(auth(tecnico)).send({ pin: '1234', code: sent.body.devCode }).expect(204);

    const stored = async () =>
      (await dataSource.query('SELECT pin_set_method, pin_set_reason, pin_set_by, pin_set_at FROM team_members WHERE registration = $1', [registration]))[0];
    expect(await stored()).toMatchObject({ pin_set_method: 'codigo', pin_set_reason: null });
    expect((await stored()).pin_set_by).toBeTruthy();

    await http().patch(pinUrl).set(auth(gestor)).send({ pin: '5678', reason: 'Funcionário sem celular' }).expect(204);
    expect(await stored()).toMatchObject({ pin_set_method: 'excecao', pin_set_reason: 'Funcionário sem celular' });

    const list = await http().get('/api/team-members').set(auth(tecnico)).expect(200);
    expect(Object.keys(list.body[0]).filter((k) => k.startsWith('pin'))).toEqual([]);
  });

  it('o link público de evacuação só soma as PETs do grupo que acionou', async () => {
    const groupA = await createGroup('EvacA');
    const groupB = await createGroup('EvacB');
    await createUser('evac-a', 'gestor', groupA);
    await createUser('evac-b', 'gestor', groupB);
    const tokenA = await login(email('evac-a'));
    const tokenB = await login(email('evac-b'));
    const body = { areas: ['altura'], location: 'Silo', unit: 'Matriz', teamSize: 7, date: '2026-09-10', start: '09:00' };
    await http().post('/api/work-permits').set(auth(tokenB)).send(await signedOpening(dataSource, groupB, body)).expect(201);
    await http()
      .post('/api/work-permits')
      .set(auth(tokenA))
      .send(await signedOpening(dataSource, groupA, { ...body, teamSize: 2 }))
      .expect(201);

    const alert = await http().post('/api/evacuation/trigger').set(auth(tokenA)).send({}).expect(200);
    const token = String(alert.body.statusUrl).split('/status/')[1];
    const status = await http().get(`/api/evacuation/public/${token}`).expect(200);
    // O id interno do alerta não abre a página pública, e ela não o revela.
    await http().get(`/api/evacuation/public/${alert.body.alertId}`).expect(400);
    await http().get(`/api/evacuation/public/${'a'.repeat(43)}`).expect(404);
    expect(status.body.alertId).toBeUndefined();

    expect(status.body.summary).toEqual({ openPets: 1, peopleInField: 2, units: 1 });
    await http().get('/api/evacuation/public/nao-e-uuid').expect(400);
  });

  it('não emite PET sem assinatura nem reaproveita assinaturas já usadas', async () => {
    const group = await createGroup('Sig');
    await createUser('sig', 'tecnico', group);
    const token = await login(email('sig'));
    const body = { areas: ['altura'], location: 'Silo', unit: 'Matriz', teamSize: 1, date: '2026-09-10', start: '09:00' };

    await http().post('/api/work-permits').set(auth(token)).send({ ...body, technician: 'Forjado' }).expect(400);
    const signed = await signedOpening(dataSource, group, body);
    await http().post('/api/work-permits').set(auth(token)).send(signed).expect(201);
    await http().post('/api/work-permits').set(auth(token)).send(signed).expect(400);
  });

  it('trocar a senha encerra as sessões anteriores', async () => {
    const group = await createGroup('Pwd');
    const userId = await createUser('pwd', 'tecnico', group);
    const oldToken = await login(email('pwd'));
    // `iat` tem precisão de segundos.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await http().patch(`/api/users/${userId}`).set(auth(root)).send({ password: 'outra-senha-9' }).expect(200);

    await http().get('/api/work-permits').set(auth(oldToken)).expect(401);
    await http().get('/api/work-permits').set(auth(await login(email('pwd'), 'outra-senha-9'))).expect(200);
  });

  it('faz esperar quem erra a senha várias vezes seguidas', async () => {
    const group = await createGroup('Lock');
    await createUser('lock', 'tecnico', group);
    for (let i = 0; i < LOGIN_FREE_FAILURES; i++) {
      await http().post('/api/auth/login').send({ email: email('lock'), password: 'errada-00' }).expect(401);
    }
    await http().post('/api/auth/login').send({ email: email('lock'), password: 'senha123' }).expect(429);
  });

  it('porteiro não lista contas nem cadastra quem entra em área de risco', async () => {
    const group = await createGroup('Rbac');
    await createUser('rbac', 'porteiro', group);
    const token = await login(email('rbac'));

    await http().get('/api/users').set(auth(token)).expect(403);
    await http().post('/api/employees').set(auth(token)).send({ name: 'X', role: 'y', canAccessRiskAreas: true }).expect(403);
    await http().post('/api/emergency-contacts').set(auth(token)).send({ name: 'X', phone: '+5545900000000' }).expect(403);
  });
});
