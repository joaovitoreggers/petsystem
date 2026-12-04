import { Component, Input, inject } from '@angular/core';
import { IconComponent } from '../../shared/icon.component';
import { HAZARD_CATALOG, HAZARD_TEXT_MAX, customHazardId, hazardIcon } from '../hazards';
import { RiskAreaId } from '../pet-mock-data';
import { PetStateService } from '../pet-state.service';

/**
 * Perigos de uma área de risco: marca o que existe no lugar e confirma que a
 * medida de controle foi aplicada. Usado no assistente comum e no modo guiado.
 */
@Component({
  selector: 'app-pet-hazards',
  standalone: true,
  imports: [IconComponent],
  template: `
    <div class="hazards" [attr.data-hazards]="areaId">
      @for (item of catalog[areaId]; track item.id) {
        <div class="hazard" [class.hazard--marked]="mark(item.id)">
          <button type="button" class="hazard__toggle" [attr.aria-pressed]="!!mark(item.id)" (click)="state.toggleHazard(item.id)">
            <app-icon [name]="icon(item.id)" [size]="30" />
            <span class="hazard__title">{{ item.hazard }}</span>
            @if (mark(item.id)) {
              <app-icon name="check" [size]="22" />
            }
          </button>
          @if (mark(item.id); as m) {
            <div class="hazard__control">
              <span>O que fazer: <strong>{{ item.control }}</strong></span>
              <button type="button" class="btn hazard__confirm" [class.btn-primary]="m.confirmed" [class.btn-secondary]="!m.confirmed" [attr.aria-pressed]="m.confirmed" (click)="state.updateHazard(item.id, { confirmed: !m.confirmed })">
                {{ m.confirmed ? '✓ Já foi feito' : 'Confirmar que foi feito' }}
              </button>
            </div>
          }
        </div>
      }

      <div class="hazard" [class.hazard--marked]="mark(customId())">
        <button type="button" class="hazard__toggle" [attr.aria-pressed]="!!mark(customId())" (click)="state.toggleHazard(customId())">
          <app-icon name="pencil" [size]="30" />
          <span class="hazard__title">Outro perigo</span>
        </button>
        @if (mark(customId()); as m) {
          <div class="hazard__control">
            <label class="field">
              <span>Qual é o perigo?</span>
              <input class="input" data-field="perigo" [maxLength]="maxLength" [value]="m.hazard" (input)="write('hazard', $event)" />
            </label>
            <label class="field">
              <span>O que fazer?</span>
              <input class="input" data-field="medida" [maxLength]="maxLength" [value]="m.control" (input)="write('control', $event)" />
            </label>
            <button type="button" class="btn hazard__confirm" [class.btn-primary]="m.confirmed" [class.btn-secondary]="!m.confirmed" [attr.aria-pressed]="m.confirmed" [disabled]="!m.hazard.trim() || !m.control.trim()" (click)="state.updateHazard(customId(), { confirmed: !m.confirmed })">
              {{ m.confirmed ? '✓ Já foi feito' : 'Confirmar que foi feito' }}
            </button>
          </div>
        }
      </div>
    </div>
  `,
  styles: [
    `
      .hazards {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .hazard {
        border: 2px solid var(--border-subtle);
        border-radius: var(--radius-md);
        background: var(--surface-1);
      }
      .hazard--marked {
        border-color: var(--color-accent);
      }
      .hazard__toggle {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        width: 100%;
        min-height: 64px;
        padding: var(--space-3) var(--space-4);
        font: inherit;
        color: inherit;
        text-align: left;
        cursor: pointer;
        background: none;
        border: 0;
      }
      .hazard__title {
        flex: 1;
        min-width: 0;
        font-size: var(--text-lg);
        font-weight: 600;
        color: var(--text-strong);
      }
      .hazard__control {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        padding: 0 var(--space-4) var(--space-4);
      }
      .hazard__confirm {
        min-height: 48px;
      }
    `,
  ],
})
export class PetHazardsComponent {
  @Input({ required: true }) areaId!: RiskAreaId;

  readonly state = inject(PetStateService);
  readonly catalog = HAZARD_CATALOG;
  readonly icon = hazardIcon;
  readonly maxLength = HAZARD_TEXT_MAX;

  customId(): string {
    return customHazardId(this.areaId);
  }

  mark(id: string) {
    return this.state.hazardMarks()[id];
  }

  // Texto mudou, a confirmação anterior deixa de valer.
  write(field: 'hazard' | 'control', event: Event): void {
    this.state.updateHazard(this.customId(), { [field]: (event.target as HTMLInputElement).value, confirmed: false });
  }
}
