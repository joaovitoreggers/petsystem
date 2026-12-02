import { Inject, Injectable, OnApplicationShutdown, Optional } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from './redis-token';

/**
 * Fecha o cliente Redis quando a aplicação encerra (`app.close()` ou SIGTERM).
 * Sem isso, a conexão aberta mantém o processo vivo: o `backend:seed` gravava
 * tudo e ficava pendurado para sempre (e o `./run.sh` nunca terminava).
 */
@Injectable()
export class RedisShutdown implements OnApplicationShutdown {
  constructor(@Optional() @Inject(REDIS_CLIENT) private readonly redis: Redis | null) {}

  async onApplicationShutdown(): Promise<void> {
    if (!this.redis || this.redis.status === 'end') return;
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}
