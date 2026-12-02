/**
 * Marca (por aba) que o visitante está no sandbox. Funções puras, sem DI,
 * para poderem ser usadas em qualquer lugar (inclusive onde o serviço não é
 * injetável). O sandbox nunca toca o back-end: com a marca ligada, o
 * interceptor responde todas as chamadas `/api` localmente (ver
 * sandbox.interceptor.ts), então nada do que o visitante faz chega ao banco.
 */
const FLAG_KEY = 'pet-sandbox.active';

// Mesma chave de sessão usada pelo app de verdade (PetStateService).
export const APP_SESSION_KEY = 'pitantech.pet.session';

function readFlag(): boolean {
  try {
    return sessionStorage.getItem(FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function isSandboxActive(): boolean {
  if (readFlag()) return true;
  // A página pública de status da evacuação pode abrir numa aba nova (link
  // do alerta simulado): o `?sandbox=1` religa o modo nessa aba.
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('sandbox') === '1') {
      sessionStorage.setItem(FLAG_KEY, '1');
      return true;
    }
  } catch {
    // armazenamento indisponível
  }
  return false;
}

export function activateSandboxFlag(): void {
  try {
    sessionStorage.setItem(FLAG_KEY, '1');
  } catch {
    // sem armazenamento: o sandbox não consegue ligar; o chamador avisa
  }
}

export function deactivateSandboxFlag(): void {
  try {
    sessionStorage.removeItem(FLAG_KEY);
    sessionStorage.removeItem(APP_SESSION_KEY);
  } catch {
    // no-op
  }
}
