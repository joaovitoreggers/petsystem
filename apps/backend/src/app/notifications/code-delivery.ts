import { createHash } from 'crypto';
import { HttpException, HttpStatus } from '@nestjs/common';
import { EphemeralStore } from '../ephemeral-store/ephemeral-store';

// Teto de códigos por telefone: impede usar as rotas para bombardear alguém de
// SMS (e gerar custo). Vale para a soma de assinatura e definição de PIN.
const MAX_SENDS = 5;
const SEND_WINDOW_MS = 15 * 60 * 1000;

/**
 * O código só volta na resposta (para testar sem Twilio) fora de produção, ou
 * com `OTP_DEV_CODE=true` num ambiente de testes: devolvê-lo em produção
 * dispensaria o telefone do titular.
 */
export function devCodeAllowed(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.OTP_DEV_CODE === 'true';
}

export async function reserveCodeSend(store: EphemeralStore, phone: string): Promise<void> {
  if (process.env.THROTTLE_DISABLED === 'true') {
    return;
  }
  const key = `otp:sent:${createHash('sha256').update(phone).digest('hex')}`;
  if ((await store.getCount(key)) >= MAX_SENDS || (await store.increment(key, SEND_WINDOW_MS)) > MAX_SENDS) {
    throw new HttpException(
      'Muitos códigos pedidos para este telefone — aguarde alguns minutos',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
