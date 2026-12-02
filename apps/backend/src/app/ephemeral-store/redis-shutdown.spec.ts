import type Redis from 'ioredis';
import { RedisShutdown } from './redis-shutdown';

describe('RedisShutdown', () => {
  it('sem Redis não faz nada', async () => {
    await expect(new RedisShutdown(null).onApplicationShutdown()).resolves.toBeUndefined();
  });

  it('fecha o cliente com quit()', async () => {
    const redis = { status: 'ready', quit: jest.fn().mockResolvedValue('OK'), disconnect: jest.fn() };
    await new RedisShutdown(redis as unknown as Redis).onApplicationShutdown();
    expect(redis.quit).toHaveBeenCalled();
    expect(redis.disconnect).not.toHaveBeenCalled();
  });

  it('se quit() falhar, derruba a conexão à força', async () => {
    const redis = { status: 'ready', quit: jest.fn().mockRejectedValue(new Error('x')), disconnect: jest.fn() };
    await new RedisShutdown(redis as unknown as Redis).onApplicationShutdown();
    expect(redis.disconnect).toHaveBeenCalled();
  });

  it('cliente já encerrado é ignorado', async () => {
    const redis = { status: 'end', quit: jest.fn(), disconnect: jest.fn() };
    await new RedisShutdown(redis as unknown as Redis).onApplicationShutdown();
    expect(redis.quit).not.toHaveBeenCalled();
  });
});
