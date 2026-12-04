/**
 * O sandbox tem endereço próprio: tudo que está sob `/sandbox` é demonstração,
 * o resto é o sistema de verdade. O modo é decidido uma única vez, pelo
 * caminho com que a página foi carregada — passar de um para o outro é sempre
 * um carregamento completo, então nada em memória atravessa a fronteira.
 *
 * Nunca é decidido por parâmetro de URL ou por armazenamento: um link não
 * pode colocar quem usa o sistema de verdade em modo demonstração, nem o
 * contrário.
 */
export const SANDBOX_BASE = '/sandbox';

export function isSandboxPath(pathname: string): boolean {
  return pathname === SANDBOX_BASE || pathname.startsWith(`${SANDBOX_BASE}/`);
}

const SANDBOX_AT_BOOT = typeof location !== 'undefined' && isSandboxPath(location.pathname);

export function isSandboxActive(): boolean {
  return SANDBOX_AT_BOOT;
}

// Chaves separadas: o sandbox nunca lê, grava ou apaga o que é do sistema de
// verdade neste navegador.
export const APP_SESSION_KEY = 'pitantech.pet.session';
export const SANDBOX_SESSION_KEY = 'pet-sandbox.session';

export function sessionStorageKey(): string {
  return isSandboxActive() ? SANDBOX_SESSION_KEY : APP_SESSION_KEY;
}
