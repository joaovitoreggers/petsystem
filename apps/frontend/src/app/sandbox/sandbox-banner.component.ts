import { Component } from '@angular/core';
import { SandboxExitDialogComponent } from './sandbox-exit-dialog.component';
import { requestSandboxExit } from './sandbox-exit';
import { SANDBOX_BASE } from './sandbox-flag';
import { SandboxProfile } from './sandbox-types';
import { SandboxService } from './sandbox.service';

const LABEL: Record<SandboxProfile, string> = {
  'platform-admin': 'Administrador da plataforma',
  admin: 'Administrador da empresa',
  gestor: 'Gestor SESMT',
  tecnico: 'Técnico de campo',
};

/** Faixa fixa no topo do sistema avisando que é o sandbox e dando as ações dele. */
@Component({
  selector: 'app-sandbox-banner',
  standalone: true,
  imports: [SandboxExitDialogComponent],
  template: `
    <div class="bar" role="region" aria-label="Sandbox">
      <span class="bar__tag">SANDBOX</span>
      <span class="bar__text">Dados fictícios, só neste navegador — nada vai ao banco.</span>
      <label class="bar__field">
        <span>Perfil</span>
        <select [value]="profile" (change)="switchProfile($event)">
          @for (p of profiles; track p) {
            <option [value]="p" [selected]="p === profile">{{ labels[p] }}</option>
          }
        </select>
      </label>
      <button type="button" (click)="restart()">Reiniciar dados</button>
      <button type="button" class="bar__exit" (click)="leave()">Sair do sandbox</button>
    </div>
    <app-sandbox-exit-dialog />
  `,
  styles: `
    .bar {
      position: relative; z-index: 60; display: flex; flex-wrap: wrap; gap: 8px 14px;
      align-items: center; padding: 6px 14px; background: #1b2733; color: #f4f1ea; font-size: 13px;
    }
    .bar__tag {
      background: #c8702a; color: #fff; font-weight: 700; letter-spacing: .08em;
      border-radius: 4px; padding: 2px 8px; font-size: 11px;
    }
    .bar__text { flex: 1 1 220px; opacity: .9; }
    .bar__field { display: flex; gap: 6px; align-items: center; }
    select, button {
      font: inherit; color: inherit; background: transparent; border: 1px solid #5d7389;
      border-radius: 6px; padding: 3px 9px; cursor: pointer;
    }
    select option { color: #1b2733; }
    button:hover, select:hover { border-color: #f4f1ea; }
    .bar__exit { background: #f4f1ea; color: #1b2733; border-color: #f4f1ea; font-weight: 600; }
  `,
})
export class SandboxBannerComponent {
  readonly labels = LABEL;
  readonly profiles = Object.keys(LABEL) as SandboxProfile[];
  readonly profile: SandboxProfile;

  constructor(private readonly sandbox: SandboxService) {
    this.profile = sandbox.currentProfile();
  }

  switchProfile(event: Event): void {
    this.sandbox.enter((event.target as HTMLSelectElement).value as SandboxProfile);
    window.location.assign(`${SANDBOX_BASE}/pet`);
  }

  restart(): void {
    if (!window.confirm('Descartar tudo o que você fez e voltar aos dados de demonstração?')) return;
    this.sandbox.reset();
    this.sandbox.enter(this.profile);
    window.location.assign(`${SANDBOX_BASE}/pet`);
  }

  leave(): void {
    requestSandboxExit();
  }
}
