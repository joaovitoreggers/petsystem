import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// Valores que aparecem no repositório (público): qualquer um conseguiria
// assinar tokens de login com eles.
const KNOWN_SECRETS = new Set(['dev-secret', 'secret', 'changeme']);
const RECOMMENDED_LENGTH = 32;

/**
 * Segredo que assina os tokens de login. Em produção a API não sobe sem um
 * segredo próprio. `ALLOW_INSECURE_JWT_SECRET=true` libera o padrão apenas
 * para um ambiente descartável, nunca exposto à internet.
 */
export function resolveJwtSecret(config: Pick<ConfigService, 'get'>): string {
  const secret = config.get<string>('JWT_SECRET')?.trim();
  const insecure = !secret || KNOWN_SECRETS.has(secret);
  if (process.env.NODE_ENV === 'production') {
    if (insecure && process.env.ALLOW_INSECURE_JWT_SECRET !== 'true') {
      throw new Error(
        'JWT_SECRET ausente ou igual a um valor público: defina um segredo próprio (ex.: openssl rand -hex 32).',
      );
    }
    if (secret && secret.length < RECOMMENDED_LENGTH) {
      Logger.warn(`JWT_SECRET curto: use ao menos ${RECOMMENDED_LENGTH} caracteres aleatórios.`, 'Auth');
    }
  }
  return secret || 'dev-secret';
}
