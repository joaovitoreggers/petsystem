import { BadRequestException, Injectable, NestMiddleware, PipeTransform } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * Tudo que chega pela URL passa por aqui. Não se "limpa" o valor: o que não
 * tem o formato esperado é recusado antes de chegar a qualquer consulta. (As
 * consultas já são parametrizadas; isto é a segunda barreira.)
 */
const MAX_URL_LENGTH = 2048;
// Letras (com acento), números, espaço, ponto, sublinhado e hífen: cobre ids,
// matrículas e credenciais. Fora disso nada: aspas, ponto e vírgula, barras,
// sinais de HTML, porcentagem restante (codificação dupla) e controles.
const SAFE_SEGMENT = /^[\p{L}\p{N} ._-]+$/u;
const INVALID = 'Endereço inválido';

export function isSafeApiUrl(url: string): boolean {
  if (url.length > MAX_URL_LENGTH) return false;
  // Nenhuma rota da API lê parâmetros de consulta: quem os manda é recusado.
  const [path, ...query] = url.split('?');
  if (query.join('?') !== '') return false;
  return path
    .split('/')
    .filter((segment) => segment !== '')
    .every((segment) => {
      let decoded: string;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        return false;
      }
      return SAFE_SEGMENT.test(decoded) && decoded !== '.' && decoded !== '..';
    });
}

@Injectable()
export class SafeUrlMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    next(isSafeApiUrl(req.originalUrl) ? undefined : new BadRequestException(INVALID));
  }
}

/** Parâmetro de rota com formato fixo (além da barreira geral acima). */
class FormatPipe implements PipeTransform<unknown, string> {
  constructor(private readonly format: RegExp) {}

  transform(value: unknown): string {
    if (typeof value !== 'string' || !this.format.test(value)) {
      throw new BadRequestException(INVALID);
    }
    return value;
  }
}

/** Matrícula de funcionário: também vale no cadastro, senão a rota não a alcança. */
export const REGISTRATION_FORMAT = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;
/** Token do link público de evacuação: 32 bytes aleatórios em base64url. */
export const PUBLIC_TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export const RegistrationParam = new FormatPipe(REGISTRATION_FORMAT);
export const WorkPermitIdParam = new FormatPipe(/^PET-\d{4}-\d{4,10}$/);
export const DraftIdParam = new FormatPipe(/^[A-Za-z0-9-]{1,64}$/);
export const CredentialIdParam = new FormatPipe(/^[A-Za-z0-9_-]{1,1400}$/);
export const PublicTokenParam = new FormatPipe(PUBLIC_TOKEN_FORMAT);
