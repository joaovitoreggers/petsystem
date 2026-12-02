/**
 * Validação do e-mail pedido na porta de entrada do sandbox. O sandbox
 * aceita qualquer e-mail válido (comercial ou pessoal); a preferência por
 * e-mail comercial é só uma orientação na tela.
 */
const EMAIL_RE = /^[^\s@"(),:;<>[\\\]]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const email = normalizeEmail(value);
  if (email.length > 254) return false;
  const [local] = email.split('@');
  if (!local || local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return false;
  }
  return EMAIL_RE.test(email);
}

const EMAIL_KEY = 'pet-sandbox.email';

/** E-mail informado na entrada do sandbox, guardado só neste navegador. */
export function readSavedEmail(): string {
  try {
    return localStorage.getItem(EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveEmail(email: string): void {
  try {
    localStorage.setItem(EMAIL_KEY, email);
  } catch {
    // sem armazenamento: o e-mail só vale para esta entrada
  }
}
