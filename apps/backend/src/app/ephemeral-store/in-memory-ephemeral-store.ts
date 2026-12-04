import { EphemeralStore } from './ephemeral-store';

interface Entry {
  value: string;
  expiresAt: number;
}

/** Implementação em memória: uma instância só, perde tudo ao reiniciar. */
export class InMemoryEphemeralStore implements EphemeralStore {
  private readonly entries = new Map<string, Entry>();
  private readonly sweepTimer: NodeJS.Timeout;

  constructor() {
    this.sweepTimer = setInterval(() => this.sweep(), 60_000);
    this.sweepTimer.unref();
  }

  async set(key: string, value: unknown, ttlMs: number): Promise<void> {
    this.entries.set(key, { value: JSON.stringify(value), expiresAt: Date.now() + ttlMs });
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.live(key);
    return entry ? (JSON.parse(entry.value) as T) : null;
  }

  async take<T>(key: string): Promise<T | null> {
    const entry = this.live(key);
    this.entries.delete(key);
    return entry ? (JSON.parse(entry.value) as T) : null;
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async increment(key: string, ttlMs: number): Promise<number> {
    // Sem `await` entre ler e gravar: o incremento precisa ser atômico, como no Redis.
    const next = Number(this.live(key)?.value ?? 0) + 1;
    this.entries.set(key, { value: String(next), expiresAt: Date.now() + ttlMs });
    return next;
  }

  async getCount(key: string): Promise<number> {
    const entry = this.live(key);
    return entry ? Number(entry.value) : 0;
  }

  close(): void {
    clearInterval(this.sweepTimer);
  }

  private live(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  private sweep(): void {
    const now = Date.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
  }
}
