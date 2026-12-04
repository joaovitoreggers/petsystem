import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app/app.module';
import { corsOptions } from './app/cors-options';
import { SITE_PHOTO_BODY_PARSER } from './app/work-permits/site-photo';

async function bootstrap() {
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
  const cors = corsOptions(process.env);
  if (cors) app.enableCors(cors === true ? undefined : cors);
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
