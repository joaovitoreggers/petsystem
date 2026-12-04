import { Component, Input, inject, signal } from '@angular/core';
import { APP_BASE_HREF, DatePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import * as QRCode from 'qrcode';
import { isSandboxActive } from '../../sandbox/sandbox-flag';
import { IconComponent } from '../../shared/icon.component';
import { WorkPermitsApiService } from '../services/work-permits-api.service';

interface WatchLink {
  url: string;
  qr: string;
  validUntil: string | null;
}

/** Botão que gera o link do vigia e o mostra como QR para o celular dele. */
@Component({
  selector: 'app-pet-watch-link',
  standalone: true,
  imports: [DatePipe, IconComponent],
  template: `
    <button type="button" class="btn btn-secondary btn-block" [disabled]="loading()" (click)="create()">
      <app-icon name="qr" [size]="16" />
      {{ loading() ? 'Gerando…' : 'Tela do vigia (QR)' }}
    </button>
    @if (error()) {
      <div class="callout callout--bad" role="alert">{{ error() }}</div>
    }
    @if (link(); as l) {
      <div class="dialog-backdrop" (click)="link.set(null)">
        <div class="dialog" role="dialog" aria-label="Tela do vigia" (click)="$event.stopPropagation()">
          <div class="dialog-title">Tela do vigia</div>
          <div class="dialog-body">
            Peça ao vigia para apontar a câmera para o código. A tela dele mostra a PET e tem o botão de alarme: entregue só a ele. Gerar um novo código faz o anterior deixar de valer.
          </div>
          <img class="watch-link__qr" [src]="l.qr" alt="QR da tela do vigia" />
          <a class="watch-link__url" [href]="l.url" target="_blank" rel="noopener noreferrer">{{ l.url }}</a>
          @if (sandbox) {
            <div class="callout callout--warn">Sandbox: os dados ficam neste navegador, então o link só abre aqui, em outra aba.</div>
          }
          @if (l.validUntil) {
            <div class="dialog-body">Funciona até {{ l.validUntil | date: 'dd/MM HH:mm' }} ou até a PET ser encerrada.</div>
          }
          <div class="dialog-actions">
            <button type="button" class="btn btn-primary" (click)="link.set(null)">Fechar</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .watch-link__qr {
        display: block;
        width: min(260px, 100%);
        margin: 0 auto;
      }
      .watch-link__url {
        font-size: var(--text-sm);
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class PetWatchLinkComponent {
  @Input({ required: true }) petId!: string;

  private readonly api = inject(WorkPermitsApiService);
  // No sandbox o app vive sob /sandbox.
  private readonly baseHref = inject(APP_BASE_HREF, { optional: true }) ?? '';

  readonly sandbox = isSandboxActive();
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly link = signal<WatchLink | null>(null);

  async create(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const { token, validUntil } = await firstValueFrom(this.api.createWatchLink(this.petId));
      const url = `${location.origin}${this.baseHref.replace(/\/$/, '')}/vigia/${token}`;
      this.link.set({ url, validUntil, qr: await QRCode.toDataURL(url, { width: 520, margin: 1 }) });
    } catch (err) {
      const message = (err as { error?: { message?: unknown } })?.error?.message;
      this.error.set(typeof message === 'string' ? message : 'Não foi possível gerar o link agora.');
    } finally {
      this.loading.set(false);
    }
  }
}
