import { createHash } from 'crypto';
import { HttpException, HttpStatus } from '@nestjs/common';
import { EphemeralStore } from '../ephemeral-store/ephemeral-store';

/** Falhas de um mesmo endereço contra uma conta antes de começar a espera. */
export const LOGIN_FREE_FAILURES = 5;
/** Primeira espera; dobra a cada nova falha, até o máximo. */
export const LOGIN_FIRST_DELAY_MS = 30 * 1000;
export const LOGIN_MAX_DELAY_MS = 15 * 60 * 1000;
/** Teto de falhas por conta somando todos os endereços. */
export const LOGIN_EMAIL_CEILING = 50;
const EMAIL_WINDOW_MS = 15 * 60 * 1000;
const PAIR_MEMORY_MS = 60 * 60 * 1000;

export interface LoginAttempt {
  /** Senha errada ou conta inexistente. */
  failed(): Promise<void>;
  succeeded(): Promise<void>;
}

/**
 * Limite de tentativas de login por conta, além do limite geral por IP.
 *
 * A espera progressiva vale para o par conta + endereço: quem erra de um
 * lugar não impede o dono de entrar de outro. O teto por conta, bem mais
 * alto, segue parando tentativas espalhadas por muitos endereços.
 *
 * A tentativa é contada antes de a senha ser comparada, para que requisições
 * simultâneas não passem todas pela mesma conferência.
 */
export async function reserveLoginAttempt(
  store: EphemeralStore,
  email: string,
  ip: string,
): Promise<LoginAttempt> {
  const account = digest(email.trim().toLowerCase());
  const pair = digest(`${account}|${ip}`);
  const emailKey = `login:fail:${account}`;
  const pairKey = `login:fail:pair:${pair}`;
  const waitKey = `login:wait:${pair}`;

  // Quem já está barrado não soma nem prolonga a espera.
  if ((await store.getCount(waitKey)) > 0 || (await store.getCount(emailKey)) >= LOGIN_EMAIL_CEILING) {
    throw tooManyAttempts();
  }
  const fromAddress = await store.increment(pairKey, PAIR_MEMORY_MS);
  // Passadas as falhas livres, só uma tentativa por vez.
  if (fromAddress > LOGIN_FREE_FAILURES && (await store.increment(waitKey, delayAfter(fromAddress))) > 1) {
    throw tooManyAttempts();
  }
  if ((await store.increment(emailKey, EMAIL_WINDOW_MS)) > LOGIN_EMAIL_CEILING) {
    throw tooManyAttempts();
  }

  return {
    async failed() {
      if (fromAddress >= LOGIN_FREE_FAILURES) {
        await store.set(waitKey, 1, delayAfter(fromAddress));
      }
    },
    async succeeded() {
      await Promise.all([store.delete(pairKey), store.delete(waitKey), store.delete(emailKey)]);
    },
  };
}

/** Espera imposta depois da n-ésima falha seguida do mesmo endereço. */
export function delayAfter(failures: number): number {
  const doublings = Math.max(0, failures - LOGIN_FREE_FAILURES);
  return Math.min(LOGIN_FIRST_DELAY_MS * 2 ** doublings, LOGIN_MAX_DELAY_MS);
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function tooManyAttempts(): HttpException {
  return new HttpException('Muitas tentativas de login — tente de novo em alguns minutos', HttpStatus.TOO_MANY_REQUESTS);
}
