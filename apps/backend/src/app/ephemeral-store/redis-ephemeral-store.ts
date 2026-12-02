import type Redis from 'ioredis';
import { EphemeralStore } from './ephemeral-store';

const PREFIX = 'petsystem:';

/** Implementação em Redis: compartilhada entre instâncias, com TTL nativo. */
export class RedisEphemeralStore implements EphemeralStore {
  constructor(private readonly redis: Redis) {}

  async set(key: string, value: unknown, ttlMs: number): Promise<void> {
    await this.redis.set(PREFIX + key, JSON.stringify(value), 'PX', ttlMs);
  }

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.redis.get(PREFIX + key);
    return raw === null ? null : (JSON.parse(raw) as T);
  }

  // GETDEL (Redis 6.2+) é atômico: de dois pedidos simultâneos com o mesmo
  // código/desafio, só um recebe o valor.
  async take<T>(key: string): Promise<T | null> {
    const raw = await this.redis.getdel(PREFIX + key);
    return raw === null ? null : (JSON.parse(raw) as T);
  }

  async delete(key: string): Promise<void> {
    await this.redis.del(PREFIX + key);
  }

  async increment(key: string, ttlMs: number): Promise<number> {
    const results = await this.redis
      .multi()
      .incr(PREFIX + key)
      .pexpire(PREFIX + key, ttlMs)
      .exec();
    return Number(results?.[0]?.[1] ?? 0);
  }

  async getCount(key: string): Promise<number> {
    const raw = await this.redis.get(PREFIX + key);
    return raw === null ? 0 : Number(raw);
  }
}
