import { Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SANDBOX_BASE } from './sandbox-flag';
import { isValidEmail, normalizeEmail, readSavedEmail, saveEmail } from './sandbox-email';
import { SandboxProfile } from './sandbox-types';
import { SandboxService } from './sandbox.service';

interface ProfileOption {
  id: SandboxProfile;
  title: string;
  description: string;
}

const PROFILES: ProfileOption[] = [
  {
    id: 'admin',
    title: 'Administrador da empresa',
    description: 'Vê tudo da empresa: painel de gestão, funcionários, locais, brigada, checklist e usuários.',
  },
  {
    id: 'tecnico',
    title: 'Técnico de campo',
    description: 'Emite, mede e encerra permissões (PET) — a experiência de quem está na frente de trabalho.',
  },
  {
    id: 'gestor',
    title: 'Gestor SESMT',
    description: 'Acompanha o painel, a análise de causas e gerencia equipe e usuários.',
  },
  {
    id: 'platform-admin',
    title: 'Administrador da plataforma',
    description: 'Visão da Pitantech: grupos de empresas e filiais (multiempresa), além de tudo o mais.',
  },
];

/**
 * Porta de entrada do sandbox (`/sandbox`): explica o que é, pede um e-mail válido, deixa o
 * visitante escolher um perfil e abre o sistema completo com dados de
 * demonstração. Recarrega a página ao entrar para o app subir já com a
 * sessão e o modo sandbox ligados.
 */
@Component({
  selector: 'app-sandbox-entry',
  standalone: true,
  imports: [RouterLink],
  template: `
    <main class="entry">
      <a href="/" class="entry__back">← Voltar ao site</a>
      <img class="entry__logo" src="brand/pitantech-logo.svg" alt="Pitantech sistemas" height="56" />
      <span class="entry__tag">Sandbox · Demonstração</span>
      <h1>Experimente o PET Digital</h1>
      <p class="entry__lede">
        O sistema completo, com dados fictícios. Tudo o que você fizer dentro do sandbox fica <b>só neste
        navegador</b> — nada é gravado no banco de dados, e ninguém mais vê o seu ambiente.
      </p>

      <div class="entry__grid" role="radiogroup" aria-label="Perfil de acesso">
        @for (p of profiles; track p.id) {
          <button
            type="button"
            class="card"
            role="radio"
            [attr.aria-checked]="selected() === p.id"
            [class.card--on]="selected() === p.id"
            (click)="selected.set(p.id)"
          >
            <span class="card__title">{{ p.title }}</span>
            <span class="card__desc">{{ p.description }}</span>
          </button>
        }
      </div>

      <form class="entry__email" (submit)="$event.preventDefault(); enter()" novalidate>
        <label for="sbx-email">Seu e-mail</label>
        <input
          id="sbx-email"
          name="email"
          type="email"
          inputmode="email"
          autocomplete="email"
          placeholder="nome@suaempresa.com.br"
          [value]="email()"
          (input)="onEmail($any($event.target).value)"
          [attr.aria-invalid]="emailInvalid()"
          aria-describedby="sbx-email-help"
        />
        <p id="sbx-email-help" class="entry__help">
          Prefira o <b>e-mail comercial</b> — assim a equipe da Pitantech pode falar com a sua empresa sobre o
          sistema. Qualquer e-mail válido é aceito.
        </p>
        <p class="entry__help">
          Ao entrar, você concorda que a Pitantech use este e-mail apenas para entrar em contato sobre o PET
          Digital. Nada além do e-mail e do perfil escolhido é enviado.
          <a routerLink="/privacidade">Aviso de privacidade</a>
        </p>
        @if (emailInvalid()) {
          <p class="entry__error" role="alert">Informe um e-mail válido, como nome@empresa.com.br.</p>
        }
      </form>

      <div class="entry__actions">
        <button type="button" class="go" [disabled]="entering()" (click)="enter()">
          {{ entering() ? 'Abrindo…' : 'Entrar no sandbox' }}
        </button>
        <span class="entry__hint">Você pode trocar de perfil ou reiniciar os dados a qualquer momento.</span>
      </div>
      @if (error()) {
        <p class="entry__error" role="alert">{{ error() }}</p>
      }
    </main>
  `,
  styles: `
    :host { display: block; min-height: 100dvh; background: #f4f1ea; color: #1b2733; }
    .entry { max-width: 880px; margin: 0 auto; padding: 40px 20px 72px; }
    .entry__back { color: #4a6580; text-decoration: none; font-size: 14px; }
    .entry__logo { display: block; height: 56px; width: auto; margin: 26px 0 0; }
    .entry__tag {
      display: block; margin: 20px 0 10px; font-size: 12px; letter-spacing: .1em;
      text-transform: uppercase; color: #b25f1f; font-weight: 700;
    }
    h1 { font-size: clamp(28px, 5vw, 40px); line-height: 1.1; margin: 0 0 14px; }
    .entry__lede { font-size: 17px; line-height: 1.55; max-width: 62ch; margin: 0 0 28px; color: #36495c; }
    .entry__grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
    .card {
      text-align: left; border: 1px solid #cfc8b8; background: #fffdf8; border-radius: 12px;
      padding: 16px; cursor: pointer; display: grid; gap: 6px; font: inherit; color: inherit;
    }
    .card:hover { border-color: #4a6580; }
    .card--on { border-color: #1b2733; box-shadow: 0 0 0 2px #1b2733 inset; }
    .card__title { font-weight: 700; }
    .card__desc { font-size: 14px; color: #4b5d6e; line-height: 1.45; }
    .entry__actions { margin-top: 24px; display: flex; flex-wrap: wrap; gap: 14px; align-items: center; }
    .go {
      background: #c8702a; color: #fff; border: 0; border-radius: 10px; padding: 14px 26px;
      font: inherit; font-weight: 700; cursor: pointer;
    }
    .go:hover:not(:disabled) { background: #b25f1f; }
    .go:disabled { opacity: .6; cursor: default; }
    .entry__hint { font-size: 14px; color: #5d6d7c; }
    .entry__email { margin-top: 24px; display: grid; gap: 6px; max-width: 460px; }
    .entry__email label { font-weight: 700; font-size: 14px; }
    .entry__email input {
      font: inherit; padding: 12px 14px; border: 1px solid #cfc8b8; border-radius: 10px;
      background: #fffdf8; color: inherit;
    }
    .entry__email input:focus { outline: 2px solid #4a6580; outline-offset: 1px; }
    .entry__email input[aria-invalid='true'] { border-color: #a02828; }
    .entry__help { margin: 0; font-size: 13px; line-height: 1.45; color: #5d6d7c; }
    .entry__error { color: #a02828; margin-top: 16px; }
  `,
})
export class SandboxEntryComponent {
  readonly profiles = PROFILES;
  readonly selected = signal<SandboxProfile>('admin');
  readonly entering = signal(false);
  readonly error = signal<string | null>(null);
  readonly email = signal(readSavedEmail());
  readonly touched = signal(false);
  readonly emailInvalid = () => this.touched() && !isValidEmail(this.email());

  constructor(private readonly sandbox: SandboxService) {}

  onEmail(value: string): void {
    this.email.set(value);
    this.error.set(null);
  }

  /**
   * Avisa a Pitantech do lead (POST /api/leads). É, junto do formulário de
   * saída, a única chamada do sandbox ao servidor de verdade: vai por `fetch`,
   * sem token nem sessão, para uma rota pública. Falha ou
   * demora nunca barram o visitante: ele entra de qualquer jeito. `keepalive`
   * deixa a requisição terminar mesmo com a página recarregando logo depois.
   */
  private sendLead(email: string): void {
    try {
      void fetch('/api/leads', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, profile: this.selected() }),
      }).catch(() => undefined);
    } catch {
      // sem rede/fetch: segue sem registrar o lead
    }
  }

  enter(): void {
    this.touched.set(true);
    if (!isValidEmail(this.email())) return;
    this.entering.set(true);
    try {
      const email = normalizeEmail(this.email());
      saveEmail(email);
      this.sendLead(email);
      this.sandbox.enter(this.selected());
      window.location.assign(`${SANDBOX_BASE}/pet`);
    } catch {
      this.entering.set(false);
      this.error.set('Não foi possível abrir o sandbox neste navegador (armazenamento bloqueado?).');
    }
  }
}
