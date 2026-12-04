import { Component, EventEmitter, Input, Output } from '@angular/core';

/** Pergunta a causa quando o oxigênio se afasta de 20,9% (NR-33 33.5.15.2). */
@Component({
  selector: 'app-pet-o2-cause',
  standalone: true,
  template: `
    <div class="callout callout--warn o2cause" role="status">
      <div class="callout__title">Atenção: o oxigênio normal é 20,9%</div>
      <div>Antes de seguir, diga o motivo da diferença. Se ninguém souber, não entre: chame o técnico de segurança.</div>
      <label class="field">
        <span>Motivo conhecido e controlado</span>
        <textarea class="input" data-o2cause maxlength="300" [value]="value" (input)="onInput($event)"></textarea>
      </label>
    </div>
  `,
  styles: [
    `
      .o2cause {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
    `,
  ],
})
export class PetO2CauseComponent {
  @Input({ required: true }) value!: string;
  @Output() readonly valueChange = new EventEmitter<string>();

  onInput(event: Event): void {
    this.valueChange.emit((event.target as HTMLTextAreaElement).value);
  }
}
