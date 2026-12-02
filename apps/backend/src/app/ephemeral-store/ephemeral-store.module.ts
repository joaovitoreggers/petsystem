import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { EPHEMERAL_STORE, EphemeralStore } from './ephemeral-store';
import { InMemoryEphemeralStore } from './in-memory-ephemeral-store';
import { RedisEphemeralStore } from './redis-ephemeral-store';
import { REDIS_CLIENT } from './redis-token';
import { RedisShutdown } from './redis-shutdown';

export { REDIS_CLIENT };

/**
 * Cliente Redis único do processo (ou `null` sem `REDIS_URL`) e o
 * armazenamento temporário construído sobre ele.
 */
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis | null => {
        const url = config.get<string>('REDIS_URL');
        if (!url) {
          if (process.env.NODE_ENV === 'production') {
            Logger.warn(
              'REDIS_URL não definida: códigos SMS, desafios de biometria e bloqueios de PIN ficam na memória deste processo e só funcionam com UMA instância do backend.',
              'EphemeralStore',
            );
          }
          return null;
        }
        const client = new Redis(url, {
          // Comandos emitidos antes da conexão ficar pronta esperam na fila
          // (sem isso, a primeira requisição depois de subir poderia falhar);
          // com o Redis fora do ar, falham rápido em vez de pendurar a requisição.
          maxRetriesPerRequest: 1,
          connectTimeout: 5_000,
        });
        client.on('error', (err) => Logger.error(`Redis: ${err.message}`, undefined, 'EphemeralStore'));
        return client;
      },
    },
    {
      provide: EPHEMERAL_STORE,
      inject: [REDIS_CLIENT],
      useFactory: (redis: Redis | null): EphemeralStore =>
        redis ? new RedisEphemeralStore(redis) : new InMemoryEphemeralStore(),
    },
    RedisShutdown,
  ],
  exports: [EPHEMERAL_STORE, REDIS_CLIENT],
})
export class EphemeralStoreModule {}
