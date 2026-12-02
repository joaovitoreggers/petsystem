import RedisMock from 'ioredis-mock';
import type Redis from 'ioredis';
import { EphemeralStore } from './ephemeral-store';
import { InMemoryEphemeralStore } from './in-memory-ephemeral-store';
import { RedisEphemeralStore } from './redis-ephemeral-store';

// Mesmo contrato, duas implementações: o que vale em memória (desenvolvimento)
// tem de valer no Redis (produção).
const implementations: [string, () => EphemeralStore][] = [
  ['em memória', () => new InMemoryEphemeralStore()],
  ['Redis', () => new RedisEphemeralStore(new RedisMock() as unknown as Redis)],
];

describe.each(implementations)('EphemeralStore (%s)', (_name, create) => {
  let store: EphemeralStore;

  beforeEach(() => {
    store = create();
  });

  it('guarda e devolve um objeto', async () => {
    await store.set('k1', { a: 1, b: ['x'] }, 5_000);
    expect(await store.get('k1')).toEqual({ a: 1, b: ['x'] });
  });

  it('devolve null para chave inexistente', async () => {
    expect(await store.get('nada')).toBeNull();
    expect(await store.take('nada')).toBeNull();
  });

  it('take devolve o valor uma única vez', async () => {
    await store.set('k2', { v: 1 }, 5_000);
    expect(await store.take('k2')).toEqual({ v: 1 });
    expect(await store.take('k2')).toBeNull();
    expect(await store.get('k2')).toBeNull();
  });

  it('só um de dois take simultâneos recebe o valor', async () => {
    await store.set('k3', { v: 1 }, 5_000);
    const results = await Promise.all([store.take('k3'), store.take('k3')]);
    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });

  it('expira depois do prazo', async () => {
    await store.set('k4', { v: 1 }, 30);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(await store.get('k4')).toBeNull();
  });

  it('conta com increment/getCount e zera ao apagar', async () => {
    expect(await store.getCount('c')).toBe(0);
    expect(await store.increment('c', 5_000)).toBe(1);
    expect(await store.increment('c', 5_000)).toBe(2);
    expect(await store.getCount('c')).toBe(2);
    await store.delete('c');
    expect(await store.getCount('c')).toBe(0);
  });

  it('o contador expira depois do prazo', async () => {
    await store.increment('c2', 30);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(await store.getCount('c2')).toBe(0);
  });
});
