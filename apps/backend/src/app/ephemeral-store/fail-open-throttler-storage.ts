import { Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';

type Increment = ThrottlerStorage['increment'];
type Record = Awaited<ReturnType<Increment>>;

/**
 * Se o Redis cair, o limite de requisições deixa de valer em vez de derrubar
 * a API inteira: o guard roda em TODAS as rotas, e uma falha do armazenamento
 * viraria erro 500 para todo mundo. O limite é uma proteção contra abuso; as
 * rotas que de fato dependem do Redis (códigos SMS, biometria, PIN) continuam
 * falhando de forma explícita.
 */
export class FailOpenThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger('Throttler');
  private lastWarningAt = 0;

  constructor(private readonly inner: ThrottlerStorage) {}

  async increment(...args: Parameters<Increment>): Promise<Record> {
    try {
      return await this.inner.increment(...args);
    } catch (err) {
      const now = Date.now();
      if (now - this.lastWarningAt > 60_000) {
        this.lastWarningAt = now;
        this.logger.warn(`Redis indisponível — limite de requisições desativado: ${(err as Error).message}`);
      }
      return { totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 };
    }
  }
}
