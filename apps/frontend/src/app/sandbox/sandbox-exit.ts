import { signal } from '@angular/core';

/**
 * Pedido para sair do sandbox. Quem quer sair (faixa do topo, botão "Sair" do
 * sistema) só liga este sinal; o diálogo de saída — que mostra o formulário
 * opcional da empresa — escuta e faz a saída de verdade.
 */
export const sandboxExitPrompt = signal(false);

export function requestSandboxExit(): void {
  sandboxExitPrompt.set(true);
}
