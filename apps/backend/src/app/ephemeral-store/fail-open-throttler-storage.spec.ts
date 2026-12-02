import type { ThrottlerStorage } from '@nestjs/throttler';
import { FailOpenThrottlerStorage } from './fail-open-throttler-storage';

describe('FailOpenThrottlerStorage', () => {
  it('repassa o resultado do armazenamento quando ele funciona', async () => {
    const record = { totalHits: 3, timeToExpire: 10, isBlocked: false, timeToBlockExpire: 0 };
    const inner = { increment: jest.fn().mockResolvedValue(record) } as unknown as ThrottlerStorage;

    const result = await new FailOpenThrottlerStorage(inner).increment('k', 60_000, 10, 0, 'default');

    expect(result).toBe(record);
  });

  it('não bloqueia ninguém quando o Redis falha', async () => {
    const inner = { increment: jest.fn().mockRejectedValue(new Error('conexão recusada')) } as unknown as ThrottlerStorage;

    const result = await new FailOpenThrottlerStorage(inner).increment('k', 60_000, 10, 0, 'default');

    expect(result.isBlocked).toBe(false);
  });
});
