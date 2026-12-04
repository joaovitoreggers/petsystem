/**
 * Mesmas regras do back-end (common/url-params.ts), que é quem decide. Aqui
 * serve para nada digitado virar outro caminho na URL e para nem chamar a API
 * com um link malformado.
 */
export const segment = (value: string): string => encodeURIComponent(value);

export const REGISTRATION_FORMAT = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;
export const PUBLIC_TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;
