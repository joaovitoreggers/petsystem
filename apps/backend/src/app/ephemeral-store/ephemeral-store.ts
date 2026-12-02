/**
 * Armazenamento de estado de vida curta (desafios de biometria, códigos
 * SMS, tentativas de PIN). Em produção fica no Redis, compartilhado entre
 * todas as instâncias do backend e sobrevivendo a reinícios; sem
 * `REDIS_URL` usa a memória do processo (desenvolvimento e testes), que só
 * funciona com uma instância.
 */
export interface EphemeralStore {
  /** Grava um valor (JSON) que some sozinho depois de `ttlMs`. */
  set(key: string, value: unknown, ttlMs: number): Promise<void>;
  get<T>(key: string): Promise<T | null>;
  /** Lê e apaga numa única operação atômica — uso único garantido. */
  take<T>(key: string): Promise<T | null>;
  delete(key: string): Promise<void>;
  /** Soma 1 ao contador e devolve o novo valor; (re)inicia o prazo de expiração. */
  increment(key: string, ttlMs: number): Promise<number>;
  getCount(key: string): Promise<number>;
}

export const EPHEMERAL_STORE = Symbol('EPHEMERAL_STORE');
