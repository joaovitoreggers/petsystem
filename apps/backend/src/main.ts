import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app/app.module';
import { SITE_PHOTO_BODY_PARSER } from './app/work-permits/site-photo';

async function bootstrap() {
  // Em produção, o segredo padrão deixaria qualquer um forjar tokens de
  // login. Não derrubamos o processo (o docker-compose local também roda com
  // NODE_ENV=production e o padrão), mas o aviso fica bem visível no log.
  if (
    process.env.NODE_ENV === 'production' &&
    (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'dev-secret')
  ) {
    Logger.warn(
      'JWT_SECRET ausente ou igual ao padrão "dev-secret": defina um segredo forte antes de expor este ambiente.',
    );
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Atrás de proxy (nginx/Traefik) o IP real vem em X-Forwarded-For; só
  // confia em proxies de rede privada, para o limite por IP não ser burlável.
  app.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback, linklocal, uniquelocal');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(compression());
  // Foto do local da PET chega como corpo binário (PUT /work-permits/:id/photo).
  app.useBodyParser('raw', SITE_PHOTO_BODY_PARSER);
  app.enableShutdownHooks();
  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);
  // CORS_ORIGIN: lista separada por vírgula. Sem ela, mantém o comportamento
  // anterior (qualquer origem) — a autenticação é por token no cabeçalho,
  // não por cookie.
  const origins = process.env.CORS_ORIGIN?.split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors(origins?.length ? { origin: origins } : undefined);
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true }),
  );
  const port = process.env.PORT || 3000;
  await app.listen(port);
  Logger.log(
    `🚀 Application is running on: http://localhost:${port}/${globalPrefix}`,
  );
}

bootstrap();
