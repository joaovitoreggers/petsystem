import { InMemoryEphemeralStore } from '../ephemeral-store/in-memory-ephemeral-store';
import {
  delayAfter,
  LOGIN_EMAIL_CEILING,
  LOGIN_FIRST_DELAY_MS,
  LOGIN_FREE_FAILURES,
  LOGIN_MAX_DELAY_MS,
  reserveLoginAttempt,
} from './login-throttle';

describe('limite de tentativas de login', () => {
  const EMAIL = 'pessoa@empresa.com';
  const HOME = '203.0.113.10';
  const AWAY = '198.51.100.20';
  let store: InMemoryEphemeralStore;

  beforeEach(() => {
    jest.useFakeTimers();
    store = new InMemoryEphemeralStore();
  });
  afterEach(() => {
    store.close();
    jest.useRealTimers();
  });

  const fail = async (ip: string, email = EMAIL) => (await reserveLoginAttempt(store, email, ip)).failed();
  const failTimes = async (times: number, ip: string) => {
    for (let i = 0; i < times; i++) await fail(ip);
  };
  const blocked = { status: 429 };

  it('deixa errar algumas vezes e então impõe espera àquele endereço', async () => {
    await failTimes(LOGIN_FREE_FAILURES, HOME);

    await expect(reserveLoginAttempt(store, EMAIL, HOME)).rejects.toMatchObject(blocked);
    jest.advanceTimersByTime(LOGIN_FIRST_DELAY_MS + 1);
    await expect(reserveLoginAttempt(store, EMAIL, HOME)).resolves.toBeDefined();
  });

  it('dobra a espera a cada nova falha, até o máximo', async () => {
    await failTimes(LOGIN_FREE_FAILURES, HOME);
    jest.advanceTimersByTime(LOGIN_FIRST_DELAY_MS + 1);
    await fail(HOME);

    jest.advanceTimersByTime(LOGIN_FIRST_DELAY_MS + 1);
    await expect(reserveLoginAttempt(store, EMAIL, HOME)).rejects.toMatchObject(blocked);
    jest.advanceTimersByTime(LOGIN_FIRST_DELAY_MS);
    await expect(reserveLoginAttempt(store, EMAIL, HOME)).resolves.toBeDefined();
    expect(delayAfter(100)).toBe(LOGIN_MAX_DELAY_MS);
  });

  it('não prolonga a espera de quem insiste enquanto está barrado', async () => {
    await failTimes(LOGIN_FREE_FAILURES, HOME);
    for (let i = 0; i < 20; i++) {
      await expect(reserveLoginAttempt(store, EMAIL, HOME)).rejects.toMatchObject(blocked);
    }

    jest.advanceTimersByTime(LOGIN_FIRST_DELAY_MS + 1);
    await expect(reserveLoginAttempt(store, EMAIL, HOME)).resolves.toBeDefined();
  });

  it('não impede o dono da conta de entrar de outro endereço', async () => {
    await failTimes(LOGIN_FREE_FAILURES, HOME);

    await expect(reserveLoginAttempt(store, EMAIL, AWAY)).resolves.toBeDefined();
  });

  it('um endereço sozinho, insistindo por horas, não alcança o teto da conta', async () => {
    for (let i = 0; i < 60; i++) {
      await fail(HOME);
      jest.advanceTimersByTime(delayAfter(i + 1) + 1);
    }

    await expect(reserveLoginAttempt(store, EMAIL, AWAY)).resolves.toBeDefined();
  });

  it('mantém o teto por conta quando as tentativas vêm de muitos endereços', async () => {
    for (let i = 0; i < LOGIN_EMAIL_CEILING; i++) await fail(`192.0.2.${i}`);

    await expect(reserveLoginAttempt(store, ` ${EMAIL.toUpperCase()} `, AWAY)).rejects.toMatchObject(blocked);
    await expect(reserveLoginAttempt(store, 'outra@empresa.com', AWAY)).resolves.toBeDefined();
  });

  it('não deixa uma rajada simultânea passar além das falhas livres', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => reserveLoginAttempt(store, EMAIL, HOME)),
    );

    // As livres, mais a única tentativa liberada depois delas.
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(LOGIN_FREE_FAILURES + 1);
  });

  it('zera a contagem depois de um login correto', async () => {
    await failTimes(LOGIN_FREE_FAILURES - 1, HOME);
    await (await reserveLoginAttempt(store, EMAIL, HOME)).succeeded();

    await failTimes(LOGIN_FREE_FAILURES - 1, HOME);
    await expect(reserveLoginAttempt(store, EMAIL, HOME)).resolves.toBeDefined();
  });
});
