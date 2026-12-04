import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { IconComponent } from '../../shared/icon.component';
import { hazardIcon } from '../hazards';
import { PET_TEAM_ROLE_LABEL, riskAreaNames } from '../pet-mock-data';
import { isSandboxActive } from '../../sandbox/sandbox-flag';
import { WatchAlarmStatus, WatchApiService, WatchView } from '../services/watch-api.service';
import { PUBLIC_TOKEN_FORMAT } from '../url-params';

const POLL_INTERVAL_MS = 30_000;

type WatchState = 'carregando' | 'ativa' | 'sem-conexao' | 'encerrada';

/**
 * Tela do vigia (NR-33 33.5.7.2), aberta pelo QR da PET, sem login. Só mostra
 * informações e aciona o alarme (em dois toques). Se o link deixar de valer (PET encerrada, vencida ou link trocado)
 * os dados saem da tela; sem conexão, fica o último retrato com o aviso.
 */
@Component({
  selector: 'app-pet-watch',
  standalone: true,
  imports: [DatePipe, IconComponent],
  templateUrl: './pet-watch.component.html',
  styleUrl: './pet-watch.component.scss',
})
export class PetWatchComponent implements OnInit, OnDestroy {
  readonly state = signal<WatchState>('carregando');
  readonly view = signal<WatchView | null>(null);
  readonly updatedAt = signal<number | null>(null);
  readonly now = signal(Date.now());
  readonly alarm = signal<WatchAlarmStatus | null>(null);
  readonly confirming = signal(false);
  readonly sending = signal(false);
  readonly alarmError = signal<string | null>(null);
  readonly sandbox = isSandboxActive();

  readonly expired = computed(() => {
    const until = this.view()?.validUntil;
    return !!until && Date.parse(until) <= this.now();
  });
  readonly areaNames = computed(() => riskAreaNames(this.view()?.areas ?? []));
  readonly lastReadings = computed(() => [...(this.view()?.readings ?? [])].reverse());

  readonly roleLabel = PET_TEAM_ROLE_LABEL;
  readonly icon = hazardIcon;

  private pollId: ReturnType<typeof setInterval> | null = null;
  private token = '';

  constructor(
    private readonly route: ActivatedRoute,
    private readonly api: WatchApiService,
  ) {}

  ngOnInit(): void {
    // Link malformado nem chega à API.
    const token = this.route.snapshot.paramMap.get('token') ?? '';
    this.token = PUBLIC_TOKEN_FORMAT.test(token) ? token : '';
    void this.refresh();
    this.pollId = setInterval(() => void this.refresh(), POLL_INTERVAL_MS);
  }

  ngOnDestroy(): void {
    this.stop();
  }

  private stop(): void {
    if (this.pollId !== null) clearInterval(this.pollId);
    this.pollId = null;
  }

  async refresh(): Promise<void> {
    this.now.set(Date.now());
    if (!this.token) return this.close();
    try {
      this.view.set(await firstValueFrom(this.api.view(this.token)));
      this.updatedAt.set(Date.now());
      this.state.set('ativa');
    } catch (err) {
      if (this.linkRefused(err)) this.close();
      else this.state.set('sem-conexao');
      return;
    }
    try {
      this.alarm.set(await firstValueFrom(this.api.alarm(this.token)));
    } catch {
      // mantém o último estado conhecido do alarme
    }
  }

  askAlarm(): void {
    this.alarmError.set(null);
    this.confirming.set(true);
  }

  cancelAlarm(): void {
    this.confirming.set(false);
  }

  async sendAlarm(): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    this.alarmError.set(null);
    try {
      this.alarm.set(await firstValueFrom(this.api.triggerAlarm(this.token)));
      this.confirming.set(false);
    } catch (err) {
      if (this.linkRefused(err)) this.close();
      else {
        this.alarmError.set('O alarme NÃO foi confirmado. Avise por rádio ou telefone AGORA e tente de novo.');
      }
    } finally {
      this.sending.set(false);
    }
  }

  private linkRefused(err: unknown): boolean {
    const status = (err as { status?: number })?.status;
    return status === 404 || status === 400;
  }

  private close(): void {
    this.stop();
    this.view.set(null);
    this.state.set('encerrada');
  }
}
