import { Component, ElementRef, effect, signal, viewChild } from '@angular/core';
import { readSavedEmail } from './sandbox-email';
import { sandboxExitPrompt } from './sandbox-exit';
import {
  buildLeadDetailsPayload,
  EMPTY_LEAD_DETAILS,
  hasLeadDetails,
  SandboxLeadDetails,
  SEGMENTS,
  SIZES,
} from './sandbox-lead';
import { SandboxService } from './sandbox.service';

/**
 * Diálogo de saída do sandbox: antes de ir, o visitante pode (opcional)
 * contar sobre a empresa para a Pitantech preparar uma demonstração sob
 * medida. O envio usa `fetch` direto (e não o HttpClient) para não cair no
 * interceptor do sandbox, que responderia localmente.
 */
@Component({
  selector: 'app-sandbox-exit-dialog',
  standalone: true,
  template: `
    @if (open()) {
      <div class="backdrop" (click)="stay()">
        <div
          class="dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sbx-exit-title"
          (click)="$event.stopPropagation()"
          (keydown.escape)="stay()"
        >
          <span class="dialog__tag">Antes de ir · leva 1 minuto</span>
          <h2 id="sbx-exit-title">Vamos montar a melhor experiência para a sua empresa?</h2>
          <p class="dialog__lede">
            O que você viu aqui usa dados fictícios. Se nos contar um pouco sobre a sua operação, a equipe da
            Pitantech prepara uma demonstração com a <b>realidade da sua empresa</b> — suas áreas de risco, os
            serviços e as NRs que vocês realmente usam — em vez de uma apresentação genérica.
          </p>
          <ul class="dialog__perks">
            <li>Demonstração sob medida para o seu segmento e o seu porte</li>
            <li>Proposta de POC já dimensionada para a sua operação</li>
            <li>Atendimento direto com quem constrói o produto</li>
          </ul>

          <form (submit)="$event.preventDefault(); sendAndLeave()" class="form" novalidate>
            <label>Seu nome
              <input #first name="name" autocomplete="name" [value]="d().name" (input)="set('name', $event)" />
            </label>
            <label>Empresa
              <input name="company" autocomplete="organization" [value]="d().company" (input)="set('company', $event)" />
            </label>
            <label>Cargo
              <input name="jobTitle" autocomplete="organization-title" [value]="d().jobTitle" (input)="set('jobTitle', $event)" />
            </label>
            <label>WhatsApp ou telefone
              <input name="phone" type="tel" inputmode="tel" autocomplete="tel" [value]="d().phone" (input)="set('phone', $event)" />
            </label>
            <label>Segmento
              <select name="segment" (change)="set('segment', $event)">
                <option value="" [selected]="!d().segment">Selecione</option>
                @for (s of segments; track s.value) {
                  <option [value]="s.value" [selected]="d().segment === s.value">{{ s.label }}</option>
                }
              </select>
            </label>
            <label>Porte da empresa
              <select name="size" (change)="set('size', $event)">
                <option value="" [selected]="!d().size">Selecione</option>
                @for (s of sizes; track s.value) {
                  <option [value]="s.value" [selected]="d().size === s.value">{{ s.label }}</option>
                }
              </select>
            </label>
            <label class="form__wide">O que você mais quer resolver?
              <textarea name="goal" rows="3" maxlength="1000" [value]="d().goal" (input)="set('goal', $event)"
                placeholder="Ex.: controlar permissões de trabalho em silos, ter as NRs em dia, agilizar a liberação…"></textarea>
            </label>
          </form>

          <p class="dialog__privacy">
            Tudo é opcional. Usamos esses dados só para falar com você sobre o PET Digital — nada é vendido.
            <a href="/privacidade" target="_blank" rel="noopener">Aviso de privacidade</a>
          </p>

          <div class="dialog__actions">
            <button type="button" class="primary" [disabled]="sending()" (click)="sendAndLeave()">
              {{ sending() ? 'Enviando…' : hasData() ? 'Enviar e sair' : 'Sair do sandbox' }}
            </button>
            @if (hasData()) {
              <button type="button" class="ghost" (click)="leave()">Sair sem enviar</button>
            }
            <button type="button" class="link" (click)="stay()">Continuar no sandbox</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed; inset: 0; z-index: 200; background: rgba(15, 23, 32, .62);
      display: grid; place-items: center; padding: 16px; overflow-y: auto;
    }
    .dialog {
      background: #fffdf8; color: #1b2733; border-radius: 16px; max-width: 640px; width: 100%;
      padding: 26px 24px; box-shadow: 0 24px 60px rgba(0, 0, 0, .35); max-height: calc(100dvh - 32px); overflow-y: auto;
    }
    .dialog__tag { font-size: 12px; letter-spacing: .1em; text-transform: uppercase; color: #b25f1f; font-weight: 700; }
    h2 { font-size: clamp(22px, 4vw, 28px); line-height: 1.15; margin: 8px 0 10px; }
    .dialog__lede { margin: 0 0 12px; line-height: 1.5; color: #36495c; }
    .dialog__perks { margin: 0 0 18px; padding-left: 18px; color: #36495c; line-height: 1.55; font-size: 14px; }
    .form { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .form label { display: grid; gap: 4px; font-size: 13px; font-weight: 700; }
    .form__wide { grid-column: 1 / -1; }
    input, select, textarea {
      font: inherit; font-weight: 400; padding: 10px 12px; border: 1px solid #cfc8b8; border-radius: 10px;
      background: #fff; color: inherit;
    }
    input:focus, select:focus, textarea:focus { outline: 2px solid #4a6580; outline-offset: 1px; }
    .dialog__privacy { font-size: 12.5px; color: #5d6d7c; margin: 14px 0 0; line-height: 1.45; }
    .dialog__actions { margin-top: 18px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    button { font: inherit; cursor: pointer; border-radius: 10px; padding: 12px 20px; }
    .primary { background: #c8702a; color: #fff; border: 0; font-weight: 700; }
    .primary:hover:not(:disabled) { background: #b25f1f; }
    .primary:disabled { opacity: .6; cursor: default; }
    .ghost { background: transparent; border: 1px solid #cfc8b8; color: inherit; }
    .link { background: none; border: 0; color: #4a6580; text-decoration: underline; padding: 12px 6px; }
    @media (max-width: 560px) { .form { grid-template-columns: 1fr; } .dialog { padding: 20px 16px; } }
  `,
})
export class SandboxExitDialogComponent {
  readonly segments = SEGMENTS;
  readonly sizes = SIZES;
  readonly open = sandboxExitPrompt;
  readonly d = signal<SandboxLeadDetails>({ ...EMPTY_LEAD_DETAILS });
  readonly sending = signal(false);
  readonly first = viewChild<ElementRef<HTMLInputElement>>('first');

  constructor(private readonly sandbox: SandboxService) {
    effect(() => {
      // Ao abrir, leva o foco para o primeiro campo (acessibilidade).
      const el = this.first();
      if (el) queueMicrotask(() => el.nativeElement.focus());
    });
  }

  hasData(): boolean {
    return hasLeadDetails(this.d());
  }

  set(key: keyof SandboxLeadDetails, event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
    this.d.update((cur) => ({ ...cur, [key]: value }));
  }

  stay(): void {
    if (!this.sending()) this.open.set(false);
  }

  sendAndLeave(): void {
    if (this.sending()) return;
    const email = readSavedEmail();
    if (this.hasData() && email) {
      this.sending.set(true);
      try {
        void fetch('/api/leads/details', {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildLeadDetailsPayload(email, this.d())),
        }).catch(() => undefined);
      } catch {
        // sem rede: sai do mesmo jeito
      }
    }
    this.leave();
  }

  leave(): void {
    this.sandbox.exit();
    window.location.assign('/');
  }
}
