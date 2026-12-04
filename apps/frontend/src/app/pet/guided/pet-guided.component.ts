import { Component, Input, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { IconComponent } from '../../shared/icon.component';
import { NOT_APPLICABLE_KEYS } from '../emission-rules';
import {
  ChecklistAnswer,
  CompanyLocation,
  GAS_LIMITS,
  GasKey,
  RISK_AREAS,
  isGasWithinLimit,
  riskAreaNames,
  riskAreaPlain,
} from '../pet-mock-data';
import { PetStateService } from '../pet-state.service';
import { PetHazardsComponent } from '../hazards-picker/pet-hazards.component';
import { PetO2CauseComponent } from '../hazards-picker/pet-o2-cause.component';
import { HAZARD_CATALOG } from '../hazards';
import { AREA_ICON, SERVICE_OPTIONS, ServiceOption, pageQuestion } from './guided-flow';
import { SpeechService } from './speech.service';

const HOUR_CHOICES = [2, 4, 8];

interface SummaryRow {
  icon: 'shield' | 'pin' | 'alert' | 'wrench' | 'clock' | 'team' | 'gauge' | 'check' | 'camera';
  label: string;
  value: string;
}

/**
 * Telas do modo guiado: a pergunta em destaque, o botão "Ouvir" e respostas
 * grandes com desenho. Equipe, foto e assinaturas continuam na tela do
 * assistente; aqui entra só a pergunta delas.
 */
@Component({
  selector: 'app-pet-guided',
  standalone: true,
  imports: [IconComponent, PetHazardsComponent, PetO2CauseComponent],
  templateUrl: './pet-guided.component.html',
  styleUrl: './pet-guided.component.scss',
})
export class PetGuidedComponent implements OnDestroy {
  @Input() unitOptions: string[] = [];

  readonly state = inject(PetStateService);
  readonly speech = inject(SpeechService);

  readonly areas = RISK_AREAS;
  readonly areaIcon = AREA_ICON;
  readonly services = SERVICE_OPTIONS;
  readonly hourChoices = HOUR_CHOICES;
  readonly limits = GAS_LIMITS;
  readonly riskAreaNames = riskAreaNames;

  readonly page = this.state.currentGuidedPage;
  readonly confined = computed(() => this.state.selectedAreas().includes('confinado'));
  readonly question = computed(() => {
    const page = this.page();
    return page ? pageQuestion(page, this.confined()) : '';
  });
  readonly questionNumber = computed(() => {
    const questions = this.state.guidedPageList().filter((p) => p.kind === 'pergunta').length;
    return { current: this.state.guidedPage() + 1, total: questions };
  });

  private readonly otherChosen = signal(false);
  readonly otherPlace = computed(() => {
    const local = this.state.fields().local;
    return this.otherChosen() || (local !== '' && !this.state.companyLocations().some((l) => l.name === local));
  });

  constructor() {
    // Mudou de tela: para de ler a anterior.
    effect(() => {
      this.state.guidedPage();
      this.state.stepIndex();
      untracked(() => this.speech.stop());
    });
  }

  ngOnDestroy(): void {
    this.speech.stop();
  }

  listen(): void {
    this.speech.speak(this.narration());
  }

  /** O que o botão "Ouvir" lê: a pergunta e, quando há, as opções ou o resumo. */
  narration(): string {
    const page = this.page();
    if (!page) return '';
    const parts = [this.question()];
    if (page.kind === 'onde') parts.push(...this.state.companyLocations().map((l) => l.name), 'Outro lugar');
    if (page.kind === 'perigo') parts.push(...this.areas.map((a) => a.plain));
    if (page.kind === 'servico') parts.push(...this.services.map((s) => s.label));
    if (page.kind === 'cuidados') {
      parts.push(...HAZARD_CATALOG[page.areaId].map((h) => `${h.hazard}: ${h.control}`), 'Outro perigo');
    }
    if (page.kind === 'ar' && this.gasStatus(page.gas) === 'bad') parts.push('Pare. Não entre. O ar está perigoso.');
    if (page.kind === 'pergunta') {
      parts.push(NOT_APPLICABLE_KEYS.has(page.key) ? 'Sim, não, ou não se usa aqui?' : 'Sim ou não?');
    }
    if (page.kind === 'conferir') parts.push(...this.summary().map((r) => `${r.label}: ${r.value}`));
    // Frase que já termina em pontuação não ganha um segundo ponto.
    return parts.join('. ').replace(/([?!.])\./g, '$1');
  }

  // ── Onde ──────────────────────────────────────────────────────────
  pickLocation(location: CompanyLocation): void {
    this.otherChosen.set(false);
    this.state.selectCompanyLocation(location);
    this.state.guidedNext();
  }

  pickOtherPlace(): void {
    if (!this.otherPlace()) this.state.setField('local', '');
    this.otherChosen.set(true);
  }

  setField(name: 'local' | 'unidade' | 'descricao' | 'fim', event: Event): void {
    this.state.setField(name, (event.target as HTMLInputElement).value);
  }

  // ── Serviço e horário ─────────────────────────────────────────────
  isService(option: ServiceOption): boolean {
    const f = this.state.fields();
    return f.descricao.trim() !== '' && f.tipo === option.tipo;
  }

  pickService(option: ServiceOption): void {
    const description = this.state.fields().descricao.trim();
    const automatic = !description || this.services.some((s) => s.label === description);
    this.state.setField('tipo', option.tipo);
    if (automatic) this.state.setField('descricao', option.label);
  }

  private readonly chosenHours = signal<{ hours: number; end: string } | null>(null);

  isHours(hours: number): boolean {
    const chosen = this.chosenHours();
    return chosen?.hours === hours && chosen.end === this.state.fields().fim;
  }

  pickHours(hours: number): void {
    const end = new Date(Date.now() + hours * 3_600_000);
    const hhmm = `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`;
    this.chosenHours.set({ hours, end: hhmm });
    this.state.setField('fim', hhmm);
  }

  // ── Ar ────────────────────────────────────────────────────────────
  gasStatus(gas: GasKey): 'empty' | 'ok' | 'bad' {
    const raw = this.state.gasInputs()[gas];
    if (raw.trim() === '' || Number.isNaN(Number(raw))) return 'empty';
    return isGasWithinLimit(gas, Number(raw)) ? 'ok' : 'bad';
  }

  setGas(gas: GasKey, event: Event): void {
    this.state.setGasInput(gas, (event.target as HTMLInputElement).value);
  }

  // ── Perguntas ─────────────────────────────────────────────────────
  acceptsNotApplicable(key: string): boolean {
    return NOT_APPLICABLE_KEYS.has(key);
  }

  answer(key: string, value: ChecklistAnswer): void {
    this.state.setChecklistAnswer(key, value);
  }

  // ── Conferir ──────────────────────────────────────────────────────
  summary(): SummaryRow[] {
    const f = this.state.fields();
    const names = (list: { name: string }[]) => list.map((m) => m.name).join(', ') || 'ninguém';
    const rows: SummaryRow[] = [
      { icon: 'pin', label: 'Lugar', value: `${f.local} · ${f.unidade}` },
      { icon: 'alert', label: 'Perigos', value: this.state.selectedAreas().map(riskAreaPlain).join(', ') },
      { icon: 'wrench', label: 'Serviço', value: f.descricao },
      { icon: 'shield', label: 'Cuidados', value: this.state.hazards().map((h) => `${h.hazard}: ${h.control}`).join('; ') },
      { icon: 'clock', label: 'Vale até', value: f.fim || '8 horas a partir de agora' },
      { icon: 'team', label: this.confined() ? 'Entram' : 'Fazem o serviço', value: names(this.state.authorizedTeam()) },
      { icon: 'team', label: 'Vigiam', value: names(this.state.vigiaTeam()) },
      { icon: 'team', label: 'Resgate', value: names(this.state.resgateTeam()) },
    ];
    if (this.state.needsGasMonitoring()) {
      const gas = this.state.liveGas();
      rows.push({
        icon: 'gauge',
        label: 'Ar',
        value: (Object.keys(this.limits) as GasKey[])
          .map((k) => `${this.limits[k].plain} ${gas[k]} ${this.limits[k].unit}`)
          .join(', '),
      });
    }
    const unanswered = this.state.checklistUnansweredCount();
    const no = this.state.checklistNaoCount();
    rows.push({
      icon: 'check',
      label: 'Perguntas',
      value: unanswered + no === 0 ? 'todas respondidas, nenhuma com não' : `${unanswered} sem resposta, ${no} com não`,
    });
    rows.push({ icon: 'camera', label: 'Foto', value: this.state.sitePhoto() ? 'anexada' : 'sem foto' });
    return rows;
  }
}
