import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { AppModule } from '../app/app.module';
import { UsersService } from '../app/users/users.service';

/** Ataques pela URL contra o app inteiro: recusa com 4xx, nunca 5xx, e nada muda no banco. */
describe('Ataques pela URL (integration)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let token: string;

  const email = `url-${Date.now()}@petsystem.local`;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleRef.get(DataSource);
    await moduleRef.get(UsersService).create({ name: 'Url', email, password: 'senha123', role: 'platform-admin' });
    const login = await http().post('/api/auth/login').send({ email, password: 'senha123' }).expect(200);
    token = login.body.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  const PAYLOADS = [
    "1'%20OR%20'1'%3D'1",
    '1%3B%20DROP%20TABLE%20users%3B--',
    '..%2F..%2F..%2Fetc%2Fpasswd',
    '%3Cscript%3Ealert(1)%3C%2Fscript%3E',
    'abc%00',
    '%2527%2520OR%25201%253D1',
    'a'.repeat(3000),
  ];
  const ROUTES: ['get' | 'patch' | 'delete' | 'post', (value: string) => string][] = [
    ['get', (v) => `/api/users/${v}`],
    ['delete', (v) => `/api/users/${v}`],
    ['get', (v) => `/api/employees/${v}`],
    ['get', (v) => `/api/work-permits/${v}`],
    ['get', (v) => `/api/work-permits/${v}/photo`],
    ['delete', (v) => `/api/team-members/${v}`],
    ['patch', (v) => `/api/company-groups/${v}`],
    ['get', (v) => `/api/company-groups/${v}/branches`],
    ['delete', (v) => `/api/companies/${v}`],
    ['delete', (v) => `/api/work-teams/${v}`],
    ['delete', (v) => `/api/company-locations/${v}`],
    ['delete', (v) => `/api/emergency-contacts/${v}`],
    ['delete', (v) => `/api/checklist-items/${v}`],
    ['get', (v) => `/api/work-permit-signatures/draft/${v}`],
    ['delete', (v) => `/api/auth/webauthn/credentials/${v}`],
    ['get', (v) => `/api/qr-validation/attempts/${v}`],
    ['post', (v) => `/api/evacuation/${v}/resolve`],
    ['get', (v) => `/api/evacuation/public/${v}`],
    ['get', (v) => `/api/watch/${v}`],
    ['get', (v) => `/api/watch/${v}/alarm`],
    ['post', (v) => `/api/watch/${v}/alarm`],
  ];

  it('recusa com 4xx todo valor hostil em todo parâmetro de rota', async () => {
    const users = async () => Number((await dataSource.query('SELECT count(*) FROM users'))[0].count);
    const before = await users();
    const failures: string[] = [];
    for (const [method, route] of ROUTES) {
      for (const payload of PAYLOADS) {
        const url = route(payload);
        const res = await http()[method](url).set({ Authorization: `Bearer ${token}` });
        if (res.status < 400 || res.status >= 500) failures.push(`${method} ${url.slice(0, 90)} → ${res.status}`);
      }
    }
    expect(failures).toEqual([]);
    expect(await users()).toBe(before);
  });

  it('responde 400, e não erro interno, a um id fora do formato', async () => {
    for (const url of ['/api/users/nao-e-um-id', '/api/work-permits/nao-e-um-id', '/api/employees/nao-e-um-id']) {
      await http().get(url).set({ Authorization: `Bearer ${token}` }).expect(400);
    }
  });

  it('recusa parâmetros de consulta, com ou sem sessão', async () => {
    await http().get('/api/work-permits?id=1%20OR%201%3D1').set({ Authorization: `Bearer ${token}` }).expect(400);
    await http().get('/api/evacuation/public/x?debug=true').expect(400);
  });
});
