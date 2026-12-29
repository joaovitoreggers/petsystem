import { Component, computed, signal, ElementRef, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { platformAuthenticatorIsAvailable } from '@simplewebauthn/browser';
import { PetStateService } from '../pet-state.service';
import {
  ChecklistAnswer,
  GAS_LIMITS,
  GasKey,
  PET_TEAM_ROLE_LABEL,
  petStatusView,
  Pet,
  buildChecklistGroups,
  isGasWithinLimit,
  riskAreaNames,
  riskAreaNrs,
} from '../pet-mock-data';
import {
  SignatureMethod,
  SignaturePetRole,
  WorkPermitSignature,
} from '../services/work-permit-signatures-api.service';
import { PetWizardComponent } from './pet-wizard.component';
import { PetSignaturePanelComponent } from './pet-signature-panel.component';
import { PetO2CauseComponent } from '../hazards-picker/pet-o2-cause.component';
import { PetWatchLinkComponent } from '../watch/pet-watch-link.component';
import { PetPrintDocumentComponent } from '../pet-print-document.component';
import { printPetDocument } from '../print-pet';
import { PetSitePhotoComponent } from '../pet-site-photo.component';
import { IconComponent } from '../../shared/icon.component';
import { IndustrialArtComponent } from '../../shared/industrial-art.component';

interface PetCardView {
  pet: Pet;
  statusLabel: string;
  statusFg: string;
  statusBg: string;
  areaLabel: string;
  nr: string;
  gasLabel: string;
}

interface MeasurementFieldView {
  key: GasKey;
  label: string;
  unit: string;
  value: string;
  color: string;
  limitText: string;
}

@Component({
  selector: 'app-pet-technician',
  standalone: true,
  imports: [
    PetWizardComponent,
    PetSignaturePanelComponent,
    PetPrintDocumentComponent,
    PetSitePhotoComponent,
    PetO2CauseComponent,
    PetWatchLinkComponent,
    IconComponent,
    IndustrialArtComponent,
    DatePipe,
  ],
  templateUrl: './pet-technician.component.html',
  styleUrls: ['./pet-technician.component.scss', './pet-login.scss'],
})
export class PetTechnicianComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  // Se este aparelho tem um autenticador de plataforma disponível (Face
  // ID/Touch ID/Windows Hello/impressão digital) — sem isso, a aba de
  // biometria só ia mostrar um prompt que o navegador nunca conseguiria
  // atender. `platformAuthenticatorIsAvailable()` é assíncrono; começa
  // otimista (true) para não piscar a UI antes da resposta chegar.
  readonly biometricSupported = signal(true);

  // Identidade exibida na home vem da sessão — antes era um nome fixo.
  readonly userName = computed(() => this.state.session()?.user.name ?? '');
  readonly userInitials = computed(() =>
    this.userName()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join(''),
  );
  readonly userRole = computed(() => {
    const role = this.state.session()?.user.role ?? '';
    const labels: Record<string, string> = {
      'platform-admin': 'Administrador da plataforma',
      admin: 'Administrador',
      gestor: 'Gestor SESMT',
      tecnico: 'Técnico de segurança',
      porteiro: 'Portaria',
      operador: 'Operador',
    };
    return labels[role] ?? role;
  });
  readonly homeKicker = computed(() => {
    const user = this.state.session()?.user;
    return user?.branchName ? `Unidade ${user.branchName}` : (user?.companyGroupName ?? 'PET Digital');
  });

  constructor(readonly state: PetStateService) {
    platformAuthenticatorIsAvailable()
      .then((available) => this.biometricSupported.set(available))
      .catch(() => this.biometricSupported.set(false));
  }

  readonly visibleCards = computed<PetCardView[]>(() =>
    this.state.visiblePets().map((pet) => this.toCard(pet)),
  );

  readonly detailPet = computed<Pet | undefined>(() =>
    this.state.pets().find((p) => p.id === this.state.detailPetId()),
  );
  readonly detailCard = computed<PetCardView | undefined>(() => {
    const pet = this.detailPet();
    return pet ? this.toCard(pet) : undefined;
  });

  readonly teamRoleLabel = PET_TEAM_ROLE_LABEL;
  readonly checklistAnswerLabel: Record<ChecklistAnswer, string> = {
    sim: 'SIM',
    nao: 'NÃO',
    na: 'NA',
  };

  // Checklist respondido na etapa "Checklist e foto" — só os itens com
  // resposta salva aparecem. Mesma lógica do painel de gestão (ver
  // PetManagerComponent.detailChecklistGroups).
  readonly detailChecklistGroups = computed(() => {
    const pet = this.detailPet();
    if (!pet?.checklist) return [];
    const checklist = pet.checklist;
    return buildChecklistGroups(pet.areas)
      .map((group) => ({
        title: group.title,
        items: group.items
          .filter((item) => checklist[item.key] !== undefined)
          .map((item) => ({ ...item, answer: checklist[item.key] })),
      }))
      .filter((group) => group.items.length > 0);
  });

  readonly detailFireWatchRounds = computed(
    () => this.detailPet()?.fireWatchRounds?.filter((r) => r.hora && r.nome) ?? [],
  );

  readonly emittedPet = computed<Pet | undefined>(() =>
    this.state.pets().find((p) => p.id === this.state.emittedPetId()),
  );

  readonly biometricTitle = computed(() => {
    switch (this.state.authPhase()) {
      case 'scan':
        return 'Aguardando confirmação…';
      case 'ok':
        return 'Identidade confirmada';
      default:
        if (!this.biometricSupported()) return 'Biometria indisponível neste aparelho';
        return this.state.hasBiometricEnrollment()
          ? 'Biometria do aparelho'
          : 'Nenhuma biometria cadastrada';
    }
  });
  readonly biometricText = computed(() => {
    switch (this.state.authPhase()) {
      case 'scan':
        return 'Siga a instrução que apareceu no seu aparelho (rosto, digital ou PIN).';
      case 'ok':
        return 'Identidade confirmada. Carregando suas permissões…';
      default:
        if (this.state.biometricAuthError()) return this.state.biometricAuthError() as string;
        if (!this.biometricSupported()) {
          return 'Este aparelho não oferece Face ID, Touch ID, Windows Hello ou impressão digital. Entre por e-mail e senha.';
        }
        return this.state.hasBiometricEnrollment()
          ? 'Toque no botão abaixo e confirme com a biometria deste aparelho.'
          : 'Entre por e-mail e senha uma vez para habilitar a biometria neste aparelho.';
    }
  });
  readonly biometricScanning = computed(() => this.state.authPhase() === 'scan');
  readonly biometricButtonLabel = computed(() => {
    if (this.state.authPhase() !== 'idle') return 'Aguarde…';
    return this.state.hasBiometricEnrollment()
      ? 'Usar biometria do aparelho'
      : 'Entre por e-mail e senha';
  });
  readonly biometricButtonDisabled = computed(
    () =>
      this.state.authPhase() !== 'idle' ||
      !this.state.hasBiometricEnrollment() ||
      !this.biometricSupported(),
  );

  startAuth(): void {
    if (!this.state.hasBiometricEnrollment()) {
      this.state.setAuthMethod('senha');
      return;
    }
    void this.state.startBiometricLogin();
  }

  // ── Cadastro de biometria (depois de um login real) ──────────────────
  confirmEnroll(): void {
    void this.state.confirmBiometricEnrollment();
  }

  skipEnroll(): void {
    this.state.skipBiometricEnrollment();
  }

  // ── Acesso por e-mail e senha ───────────────────────────────────────
  readonly passwordVisible = signal(false);

  togglePasswordVisible(): void {
    this.passwordVisible.update((v) => !v);
  }

  onLoginEmail(event: Event): void {
    this.state.setLoginEmail((event.target as HTMLInputElement).value);
  }

  onLoginPassword(event: Event): void {
    this.state.setLoginPassword((event.target as HTMLInputElement).value);
  }

  /** Enter no formulário entra, como em qualquer tela de login. */
  submitLogin(event: Event): void {
    event.preventDefault();
    this.state.loginWithPassword();
  }

  readonly cancelDialogOpen = signal(false);
  readonly cancelReason = signal('');
  readonly closingSignature = signal<WorkPermitSignature | null>(null);

  readonly canConfirmCancel = computed(
    () =>
      this.cancelReason().trim().length > 0 &&
      this.closingSignature() !== null &&
      (!this.state.closingAlarm() || this.alarmAcknowledged()),
  );

  // Snapshot canônico do que está sendo assinado no encerramento — precisa
  // bater byte a byte com buildClosingSnapshot() no back-end (ver
  // closing-snapshot.ts), mesmo raciocínio do snapshot de abertura.
  readonly closingContentSnapshot = computed<Record<string, unknown>>(() => {
    const timestamp = this.state.closingTimestamp();
    return {
      workPermitId: this.state.detailPetId(),
      end: timestamp?.end ?? '',
      durationMinutes: timestamp?.durationMinutes ?? 0,
      reason: this.cancelReason().trim() || null,
    };
  });

  readonly alarmAcknowledged = signal(false);

  onAlarmAcknowledged(event: Event): void {
    this.alarmAcknowledged.set((event.target as HTMLInputElement).checked);
    this.state.closingPetError.set(null);
  }

  openCancelDialog(): void {
    this.cancelReason.set('');
    this.closingSignature.set(null);
    this.state.ensureClosingTimestamp();
    this.alarmAcknowledged.set(false);
    this.state.closingAlarm.set(null);
    this.state.closingPetError.set(null);
    void this.state.loadClosingAlarm();
    this.cancelDialogOpen.set(true);
  }

  closeCancelDialog(): void {
    this.cancelDialogOpen.set(false);
    this.state.resetClosingTimestamp();
  }

  onCancelReasonChange(event: Event): void {
    this.cancelReason.set((event.target as HTMLTextAreaElement).value);
  }

  onClosingSigned(signature: WorkPermitSignature): void {
    this.closingSignature.set(signature);
  }

  // Não fecha o diálogo até confirmar sucesso — se a chamada falhar
  // (servidor fora do ar, assinatura ficou inválida), o erro precisa
  // continuar visível ali, não desaparecer junto com o diálogo (mesmo
  // raciocínio de finishPet() no assistente).
  async confirmCancel(): Promise<void> {
    const signature = this.closingSignature();
    if (!this.canConfirmCancel() || !signature) return;
    await this.state.encerrarPet(
      this.cancelReason().trim(),
      [signature.id],
      !!this.state.closingAlarm() && this.alarmAcknowledged(),
    );
    if (!this.state.closingPetError()) {
      this.cancelDialogOpen.set(false);
    }
  }

  // Leitura manual pós-emissão: mesmo padrão da etapa 3 do assistente,
  // sem sensor conectado.
  readonly measurementFields = computed<MeasurementFieldView[]>(() => {
    const inputs = this.state.measurementGasInputs();
    const keys: GasKey[] = ['o2', 'co', 'h2s', 'lel'];
    return keys.map((key) => {
      const limit = GAS_LIMITS[key];
      const raw = inputs[key];
      const hasValue = raw.trim() !== '' && !Number.isNaN(Number(raw));
      const color = !hasValue
        ? 'var(--color-neutral-600)'
        : isGasWithinLimit(key, Number(raw))
          ? 'var(--status-ok)'
          : 'var(--status-bad)';
      return {
        key,
        label: limit.plain,
        unit: limit.unit,
        value: raw,
        color,
        limitText: limit.limitText,
      };
    });
  });

  printPet(): void {
    void printPetDocument(this.host.nativeElement.querySelector('app-pet-print-document'));
  }

  openMeasurement(): void {
    this.state.openMeasurementDialog();
  }

  closeMeasurement(): void {
    this.state.closeMeasurementDialog();
  }

  onMeasurementGasInputChange(key: GasKey, event: Event): void {
    this.state.setMeasurementGasInput(
      key,
      (event.target as HTMLInputElement).value,
    );
  }

  confirmMeasurement(): void {
    this.state.confirmMeasurement();
  }

  private toCard(pet: Pet): PetCardView {
    const status = petStatusView(pet, this.state.clock());
    const gasLabel = pet.gas ? `O₂ ${pet.gas.o2.toFixed(1)}%` : 'sem gases';
    return {
      pet,
      statusLabel: status.label,
      statusFg: status.fg,
      statusBg: status.bg,
      areaLabel: riskAreaNames(pet.areas),
      nr: riskAreaNrs(pet.areas),
      gasLabel,
    };
  }

  signatureRoleLabel(role: SignaturePetRole): string {
    if (role === 'emitente') return 'emitente';
    if (role === 'executante') return 'executante';
    if (role === 'vigia') return 'vigia';
    return 'encerramento';
  }

  signatureMethodLabel(method: SignatureMethod): string {
    if (method === 'biometria') return 'biometria';
    if (method === 'cracha_pin') return 'crachá + PIN';
    return 'código SMS/WhatsApp';
  }
}
