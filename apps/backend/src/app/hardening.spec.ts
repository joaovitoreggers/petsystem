import { assertDemoSeedAllowed } from '../demo-seed-guard';
import { resolveJwtSecret } from './auth/jwt-secret';
import { corsOptions } from './cors-options';
import { maskEmail, redact } from './privacy/mask';

describe('proteções de configuração', () => {
  const previous = { ...process.env };
  afterEach(() => {
    process.env = { ...previous };
  });
  const config = (value?: string) => ({ get: () => value }) as never;

  it('não sobe em produção sem um JWT_SECRET próprio', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_INSECURE_JWT_SECRET;

    expect(() => resolveJwtSecret(config(undefined))).toThrow('JWT_SECRET');
    expect(() => resolveJwtSecret(config('dev-secret'))).toThrow('JWT_SECRET');
    expect(resolveJwtSecret(config('a'.repeat(64)))).toBe('a'.repeat(64));
  });

  it('só libera outras origens em produção quando configuradas', () => {
    expect(corsOptions({ NODE_ENV: 'production' })).toBeNull();
    expect(corsOptions({ NODE_ENV: 'development' })).toBe(true);
    expect(corsOptions({ NODE_ENV: 'production', CORS_ORIGIN: 'https://a.com, https://b.com' })).toEqual({
      origin: ['https://a.com', 'https://b.com'],
    });
  });

  it('bloqueia o seed de demonstração em produção', () => {
    expect(() => assertDemoSeedAllowed({ NODE_ENV: 'production' })).toThrow('bloqueado');
    expect(() => assertDemoSeedAllowed({ NODE_ENV: 'production', ALLOW_DEMO_SEED: 'true' })).not.toThrow();
  });

  it('mascara e-mail e telefone nos logs', () => {
    expect(maskEmail('maria.souza@empresa.com')).toBe('ma***@empresa.com');
    expect(redact('falha para maria@empresa.com e +5545999990000')).toBe('falha para ma***@empresa.com e ***0000');
  });
});
