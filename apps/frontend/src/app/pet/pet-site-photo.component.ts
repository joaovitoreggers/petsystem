import { Component, Input, OnChanges, OnDestroy, SimpleChanges, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { WorkPermitsApiService } from './services/work-permits-api.service';

/**
 * Foto do ponto de entrada de uma PET. A imagem só sai da API com o token da
 * sessão, então é buscada como Blob e exibida por URL de objeto (um
 * `<img src="/api/...">` iria sem credencial e levaria 401).
 */
@Component({
  selector: 'app-pet-site-photo',
  standalone: true,
  template: `
    @if (url(); as src) {
      <img class="site-photo__img" [src]="src" alt="Foto do ponto de entrada" />
    } @else if (failed()) {
      <div class="site-photo__msg">Não foi possível carregar a foto agora.</div>
    } @else {
      <div class="site-photo__msg">Carregando foto…</div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .site-photo__img {
      display: block;
      width: 100%;
      max-height: 360px;
      object-fit: contain;
      border-radius: var(--radius-md, 8px);
      background: var(--surface-muted, #f1f1f1);
    }
    .site-photo__msg {
      padding: var(--space-3, 12px);
      color: var(--text-muted, #667);
      font-size: var(--text-sm, 0.875rem);
    }
  `,
})
export class PetSitePhotoComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) petId!: string;

  private readonly api = inject(WorkPermitsApiService);
  readonly url = signal<string | null>(null);
  readonly failed = signal(false);
  private objectUrl: string | null = null;
  private requestedFor: string | null = null;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['petId'] && this.petId !== this.requestedFor) void this.load();
  }

  ngOnDestroy(): void {
    this.release();
  }

  private async load(): Promise<void> {
    const id = this.petId;
    this.requestedFor = id;
    this.release();
    this.url.set(null);
    this.failed.set(false);
    try {
      const blob = await firstValueFrom(this.api.fetchPhoto(id));
      if (this.requestedFor !== id) return; // outra PET foi aberta nesse meio-tempo
      this.objectUrl = URL.createObjectURL(blob);
      this.url.set(this.objectUrl);
    } catch {
      if (this.requestedFor === id) this.failed.set(true);
    }
  }

  private release(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }
}
