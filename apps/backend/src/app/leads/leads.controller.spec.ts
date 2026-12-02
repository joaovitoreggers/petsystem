import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';

describe('LeadsController', () => {
  let app: INestApplication;
  const capture = jest.fn().mockResolvedValue('sent');

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [LeadsController],
      providers: [{ provide: LeadsService, useValue: { capture } }],
    }).compile();
    app = mod.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });
  afterAll(() => app.close());

  it('aceita e-mail válido com perfil e responde 202', async () => {
    await request(app.getHttpServer()).post('/leads').send({ email: 'a@b.com', profile: 'tecnico' }).expect(202);
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ email: 'a@b.com', profile: 'tecnico' }));
  });

  it('rejeita e-mail inválido e perfil desconhecido', async () => {
    await request(app.getHttpServer()).post('/leads').send({ email: 'nope' }).expect(400);
    await request(app.getHttpServer()).post('/leads').send({ email: 'a@b.com', profile: 'x' }).expect(400);
  });
});
