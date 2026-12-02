import { Injectable } from '@angular/core';

/**
 * Guarda o JWT da sessão fora de PetStateService de propósito: o interceptor
 * HTTP precisa ler esse token em toda chamada, inclusive nas que
 * PetStateService dispara do próprio construtor (loadFromBackend()) — se o
 * interceptor injetasse PetStateService diretamente, essa primeira chamada
 * criaria uma dependência circular (NG0200) porque o serviço ainda estaria
 * sendo construído. Este serviço não depende de nada, então quebra o ciclo.
 */
@Injectable({ providedIn: 'root' })
export class AuthTokenService {
  private token: string | null = null;

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  // Chamado pelo interceptor quando a API recusa o token (expirado ou
  // inválido) — quem registra o tratamento é o PetStateService, que leva o
  // usuário de volta à tela de login. Fica aqui, e não no interceptor, pelo
  // mesmo motivo do token: evitar dependência circular.
  private unauthorizedHandler: (() => void) | null = null;

  onUnauthorized(handler: () => void): void {
    this.unauthorizedHandler = handler;
  }

  notifyUnauthorized(): void {
    this.unauthorizedHandler?.();
  }
}
