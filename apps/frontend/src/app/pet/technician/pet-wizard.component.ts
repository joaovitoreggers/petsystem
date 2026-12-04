import { Component, ElementRef, OnDestroy, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import jsQR from 'jsqr';
import { PetStateService } from '../pet-state.service';
import { TenancyApiService } from '../services/tenancy-api.service';
import { WorkPermitSignature } from '../services/work-permit-signatures-api.service';
import {
  AREA_NOTE,
  ChecklistAnswer,
  GAS_LIMITS,
  GasKey,
  PLAIN_CHECKLIST,
  PetTeamRole,
  RISK_AREAS,
  RiskAreaId,
  STEP_NAME,
  TeamMember,
  decodeBadgeQr,
  isGasWithinLimit,
  riskAreaNames,
  riskAreaNr,
  riskAreaNrs,
  riskAreaPlain,
} from '../pet-mock-data';
import { IconComponent } from '../../shared/icon.component';
import { NOT_APPLICABLE_KEYS } from '../emission-rules';
import { resizeSitePhoto } from '../site-photo';
import { PetSignaturePanelComponent } from './pet-signature-panel.component';
import { PetGuidedComponent } from '../guided/pet-guided.component';
import type { GuidedSigner } from '../guided/guided-flow';
import { PetHazardsComponent } from '../hazards-picker/pet-hazards.component';
import { PetO2CauseComponent } from '../hazards-picker/pet-o2-cause.component';

interface GaugeView {
  key: GasKey;
  label: string;
  unit: string;
  value: string;
  color: string;
  limitText: string;
}

interface TeamRoleField {
  id: PetTeamRole;
  label: string;
  noun: string;
  emptyLabel: string;
}

function teamRoleFields(confined: boolean): TeamRoleField[] {
  return [
    {
      id: 'equipe',
      label: confined ? 'Quem vai entrar' : 'Quem vai fazer o serviço',
      noun: 'executante',
      emptyLabel: 'Ninguém adicionado ainda.',
    },
    {
      id: 'vigia',
      label: confined ? 'Quem fica fora vigiando' : 'Quem fica vigiando',
      noun: 'vigia',
      emptyLabel: 'Ninguém adicionado ainda.',
    },
    { id: 'resgate', label: 'Quem faz o resgate', noun: 'socorrista', emptyLabel: 'Ninguém adicionado ainda.' },
  ];
}

const OTHER_LOCATION = '__outro__';

type WizardFieldName =
  | 'descricao'
  | 'tipo'
  | 'inicio'
  | 'fim'
  | 'local'
  | 'unidade';

@Component({
  selector: 'app-pet-wizard',
  standalone: true,
  imports: [IconComponent, PetSignaturePanelComponent, PetGuidedComponent, PetHazardsComponent, PetO2CauseComponent],
  templateUrl: './pet-wizard.component.html',
  styleUrls: ['./pet-wizard.component.scss', './pet-wizard-instruments.scss'],
})
export class PetWizardComponent implements OnDestroy {
  @ViewChild('photoInput') photoInputRef?: ElementRef<HTMLInputElement>;
  @ViewChild('qrVideo') qrVideoRef?: ElementRef<HTMLVideoElement>;
  @ViewChild('body') bodyRef?: ElementRef<HTMLElement>;

  readonly areas = RISK_AREAS;

  // Filiais reais do grupo da sessão, assim que carregam.
  private readonly branchNames = signal<string[]>([]);

  // Lista do seletor "Unidade": as filiais do grupo e, como complemento (ou
  // quando a chamada falha / o grupo não tem filiais cadastradas), as
  // unidades já usadas nos locais e no quadro de funcionários.
  readonly unitOptions = computed(() => {
    const names = new Set<string>(this.branchNames());
    for (const l of this.state.companyLocations()) if (l.unit) names.add(l.unit);
    for (const m of this.state.teamMembers()) if (m.unit) names.add(m.unit);
    return [...names].sort((a, b) => a.localeCompare(b));
  });

  constructor(
    readonly state: PetStateService,
    private readonly tenancyApi: TenancyApiService,
  ) {
    const companyGroupId = this.state.session()?.user.companyGroupId;
    if (companyGroupId) {
      this.loadBranchNames([companyGroupId]);
    } else if (this.state.session()?.user.role === 'platform-admin') {
      // Administrador da plataforma não tem grupo na sessão: junta as
      // filiais de todos os grupos.
      this.loadAllGroupsBranchNames();
    }
    // Avançar/voltar pra outra etapa com a câmera ligada não destrói o
    // componente (é o mesmo assistente, só troca o stepIndex) — sem isto
    // a câmera continuaria ligada em segundo plano depois que a etapa
    // "Crachá e permissão" saísse de tela.
    effect(() => {
      if (this.state.currentStep() !== 'qr') this.stopQrScan();
    });
    // Modo guiado: cada tela nova começa no topo e sem câmera aberta.
    effect(() => {
      this.state.guidedPage();
      this.state.stepIndex();
      untracked(() => {
        this.stopQrScan();
        if (this.state.guided()) this.bodyRef?.nativeElement.scrollTo?.({ top: 0 });
      });
    });
    // Rascunho no aparelho, para um recarregamento não apagar o preenchimento.
    effect(() => this.state.autosaveDraft());
    // `date`/`start` da PET precisam ficar fixos a partir daqui — ver
    // PetStateService.ensureOpeningTimestamp().
    effect(() => {
      if (this.state.currentStep() === 'sig') this.state.ensureOpeningTimestamp();
    });
  }

  private async loadAllGroupsBranchNames(): Promise<void> {
    try {
      const groups = await firstValueFrom(this.tenancyApi.findGroups());
      await this.loadBranchNames(groups.map((g) => g.id));
    } catch {
      // mantém a lista vazia
    }
  }

  private async loadBranchNames(groupIds: string[]): Promise<void> {
    try {
      const lists = await Promise.all(groupIds.map((id) => firstValueFrom(this.tenancyApi.findBranches(id))));
      this.branchNames.set(lists.flat().map((b) => b.name));
      // Só uma unidade possível: já deixa selecionada.
      const options = this.unitOptions();
      if (options.length === 1 && !this.fieldValue('unidade')) {
        this.state.setField('unidade', options[0]);
      }
    } catch {
      // mantém a lista vazia
    }
  }

  // ── Modo guiado ───────────────────────────────────────────────────
  // Equipe, foto e assinaturas usam a mesma tela do assistente comum, mostrando
  // uma parte por vez; o resto é desenhado por PetGuidedComponent.
  readonly classicStep = computed(() => {
    if (!this.state.guided()) return this.state.currentStep();
    const page = this.state.currentGuidedPage();
    return page && ['equipe', 'foto', 'assinar'].includes(page.kind) ? page.step : undefined;
  });
  readonly visibleRoleFields = computed(() => {
    const page = this.state.currentGuidedPage();
    return this.state.guided() && page?.kind === 'equipe'
      ? this.teamRoleFields().filter((f) => f.id === page.role)
      : this.teamRoleFields();
  });
  readonly visibleCheckGroups = computed(() => (this.state.guided() ? [] : this.checkGroups()));

  isSignerHidden(signer: GuidedSigner): boolean {
    const page = this.state.currentGuidedPage();
    return this.state.guided() && page?.kind === 'assinar' && page.signer !== signer;
  }

  missing() {
    return this.state.guided() ? this.state.guidedProblem() : this.state.advanceProblem();
  }

  goNext(): void {
    if (this.state.guided()) this.state.guidedNext();
    else this.state.advance();
  }

  goBack(): void {
    if (this.state.guided()) this.state.guidedBack();
    else this.state.back();
  }

  nextLabel(): string {
    const lastPage = this.state.guidedPage() >= this.state.guidedPageList().length - 1;
    return this.state.guided() && !lastPage ? 'Avançar' : this.state.advanceStepLabel();
  }

  triggerPhotoPicker(): void {
    this.photoInputRef?.nativeElement.click();
  }

  // Mensagem quando a foto escolhida não pôde ser usada (não é imagem, não
  // abre etc.) — antes o arquivo era aceito sem conferir nada.
  readonly photoError = signal<string | null>(null);

  async onPhotoSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.photoError.set(null);
    try {
      this.state.setSitePhoto(await resizeSitePhoto(file));
    } catch (err) {
      this.photoError.set(err instanceof Error ? err.message : 'Não foi possível usar essa foto.');
    }
    // Permite escolher o mesmo arquivo de novo depois de um erro.
    input.value = '';
  }

  removePhoto(event: Event): void {
    event.stopPropagation();
    this.photoError.set(null);
    this.state.setSitePhoto(null);
    if (this.photoInputRef) this.photoInputRef.nativeElement.value = '';
  }

  readonly stepLabel = computed(() => {
    const step = this.state.currentStep();
    if (step === 'metodo' && this.state.guided()) return 'Onde';
    return step ? STEP_NAME[step] : '';
  });
  readonly stepNumber = computed(() => this.state.stepIndex() + 1);
  readonly stepTotal = computed(() => this.state.steps().length);
  readonly stepBars = computed(() =>
    this.state
      .steps()
      .map((_, i) =>
        i <= this.state.stepIndex()
          ? 'var(--color-accent)'
          : 'var(--color-neutral-300)',
      ),
  );

  readonly selectedAreaNames = computed(() =>
    this.state
      .selectedAreas()
      .map(riskAreaPlain)
      .join(' + '),
  );
  readonly selectedNrs = computed(() =>
    riskAreaNrs(this.state.selectedAreas()),
  );
  readonly areaNotes = computed(() =>
    this.state.selectedAreas().map((id) => ({ id, text: AREA_NOTE[id] })),
  );

  // Leitura manual: o técnico digita o valor que leu no detector portátil —
  // sem simulação nem pareamento automático de aparelho.
  readonly gauges = computed<GaugeView[]>(() => {
    const inputs = this.state.gasInputs();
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

  onGasInputChange(key: GasKey, event: Event): void {
    this.state.setGasInput(key, (event.target as HTMLInputElement).value);
  }

  readonly atmosphereOk = computed(() => !this.state.atmosphereOutOfRange());

  // EPI é um bloco único da PET (não repete por área), seguido pelo
  // checklist específico de cada área de risco selecionada — ver
  // PetStateService.checklistGroups (também usado por canAdvance() pra
  // bloquear item sem resposta ou marcado NÃO). Não é uma referência
  // direta ao signal (`= this.state.checklistGroups`): campo de classe
  // inicializa antes da property do construtor ser atribuída, e `state`
  // ainda seria undefined nesse ponto — o wrapper adia a leitura pra
  // quando o template efetivamente chamar checkGroups().
  readonly checkGroups = computed(() => this.state.checklistGroups());

  // Frase do banner de bloqueio — monta só as partes que existem (pode
  // haver só sem-resposta, só NÃO, ou os dois) sem deixar pontuação
  // sobrando quando uma das duas contagens é zero.
  readonly checklistBlockedSummary = computed(() => {
    const unanswered = this.state.checklistUnansweredCount();
    const nao = this.state.checklistNaoCount();
    const parts: string[] = [];
    if (unanswered > 0) {
      parts.push(unanswered === 1 ? '1 item sem resposta' : `${unanswered} itens sem resposta`);
    }
    if (nao > 0) {
      parts.push(nao === 1 ? '1 item marcado como NÃO' : `${nao} itens marcados como NÃO`);
    }
    return parts.join(' · ');
  });

  readonly checklistOptions: { value: ChecklistAnswer; label: string }[] = [
    { value: 'sim', label: 'SIM' },
    { value: 'nao', label: 'NÃO' },
    { value: 'na', label: 'NÃO SE APLICA' },
  ];

  // "NA" só aparece nos itens "quando aplicável".
  optionsFor(key: string) {
    return this.checklistOptions.filter((o) => o.value !== 'na' || NOT_APPLICABLE_KEYS.has(key));
  }

  checklistAnswer(key: string): ChecklistAnswer | undefined {
    return this.state.checklistAnswer(key);
  }

  setChecklistAnswer(key: string, answer: ChecklistAnswer): void {
    this.state.setChecklistAnswer(key, answer);
  }

  // Trabalho a quente (NR-18) não é uma área de risco selecionável no
  // momento (ver RiskAreaId em pet-mock-data.ts), então isto nunca é
  // verdadeiro hoje — mantido pronto para quando o escopo crescer de novo.
  readonly needsFireWatch = computed(() => false);

  onFireWatchTimeChange(index: number, event: Event): void {
    this.state.updateFireWatchRound(index, {
      hora: (event.target as HTMLInputElement).value,
    });
  }

  onFireWatchNameChange(index: number, event: Event): void {
    this.state.updateFireWatchRound(index, {
      nome: (event.target as HTMLInputElement).value,
    });
  }

  // Nomes dos locais cadastrados pela empresa (ver "Locais" no menu).
  readonly locationOptions = computed(() => this.state.companyLocations().map((l) => l.name));

  // "Outro lugar": local que não está no cadastro, digitado só nesta PET.
  private readonly otherLocationChosen = signal(false);

  isOtherLocation(): boolean {
    const local = this.fieldValue('local');
    return this.otherLocationChosen() || (local !== '' && !this.locationOptions().includes(local));
  }

  onLocationSelect(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const other = value === OTHER_LOCATION;
    this.otherLocationChosen.set(other);
    this.state.setField('local', other ? '' : value);
  }

  readonly otherLocationValue = OTHER_LOCATION;

  readonly badgeStatusLabel = (status: 'ok' | 'prox' | 'venc') =>
    status === 'ok' ? '✓' : status === 'prox' ? '!' : '✕';
  readonly badgeStatusColor = (status: 'ok' | 'prox' | 'venc') =>
    status === 'ok'
      ? 'var(--status-ok)'
      : status === 'prox'
        ? 'var(--status-warn)'
        : 'var(--status-bad)';

  readonly teamRoleFields = computed(() => teamRoleFields(this.state.selectedAreas().includes('confinado')));

  onEmployeeSearchChange(event: Event): void {
    this.state.setEmployeeSearchQuery((event.target as HTMLInputElement).value);
  }

  selectEmployee(member: TeamMember): void {
    this.state.selectEmployeeFromSearch(member);
  }

  toggleAddPanel(role: PetTeamRole): void {
    this.stopQrScan();
    this.state.toggleAddPanel(role);
  }

  confirmAdd(): void {
    this.stopQrScan();
    this.state.confirmAddCurrentBadge();
  }

  // ── Leitura do QR do crachá pela câmera ───────────────────────────
  // O QR é gerado na tela Funcionários (ver PetTeamComponent.openQrDialog)
  // e codifica só a matrícula (decodeBadgeQr, em pet-mock-data.ts) — decodificado
  // aqui, resolve pro mesmo TeamMember que a busca por texto já resolvia.
  readonly qrScanning = signal(false);
  readonly qrScanError = signal<string | null>(null);

  private qrStream: MediaStream | null = null;
  private qrAnimationFrameId: number | null = null;
  private qrCanvas: HTMLCanvasElement | null = null;

  async startQrScan(): Promise<void> {
    this.qrScanError.set(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      this.qrScanError.set('Este navegador não permite acesso à câmera.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      this.qrStream = stream;
      this.qrScanning.set(true);
      // A tag <video> só existe no DOM depois do @if (qrScanning()) — espera
      // o próximo ciclo de detecção de mudanças pra achar a ref.
      queueMicrotask(() => {
        const video = this.qrVideoRef?.nativeElement;
        if (!video) return;
        video.srcObject = stream;
        video.play();
        this.qrAnimationFrameId = requestAnimationFrame(this.tickQrScan);
      });
    } catch (err) {
      this.qrScanError.set(qrCameraErrorMessage(err));
    }
  }

  stopQrScan(): void {
    if (this.qrAnimationFrameId !== null) {
      cancelAnimationFrame(this.qrAnimationFrameId);
      this.qrAnimationFrameId = null;
    }
    this.qrStream?.getTracks().forEach((track) => track.stop());
    this.qrStream = null;
    this.qrScanning.set(false);
  }

  private readonly tickQrScan = (): void => {
    const video = this.qrVideoRef?.nativeElement;
    if (!video || video.readyState !== video.HAVE_ENOUGH_DATA) {
      this.qrAnimationFrameId = requestAnimationFrame(this.tickQrScan);
      return;
    }
    const canvas = (this.qrCanvas ??= document.createElement('canvas'));
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      this.qrAnimationFrameId = requestAnimationFrame(this.tickQrScan);
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(frame.data, frame.width, frame.height);
    if (code) {
      this.handleQrDecoded(code.data);
      return;
    }
    this.qrAnimationFrameId = requestAnimationFrame(this.tickQrScan);
  };

  private handleQrDecoded(text: string): void {
    this.stopQrScan();
    const registration = decodeBadgeQr(text);
    if (!registration) {
      this.qrScanError.set('QR code não reconhecido — não é um crachá do PET Digital.');
      return;
    }
    const member = this.state.teamMembers().find((m) => m.registration === registration);
    if (!member) {
      this.qrScanError.set(`Matrícula ${registration} não encontrada no cadastro de funcionários.`);
      return;
    }
    this.selectEmployee(member);
  }

  ngOnDestroy(): void {
    this.stopQrScan();
  }

  toggleArea(id: RiskAreaId): void {
    this.state.toggleArea(id);
  }

  // Etapa "metodo": qual dos dois cartões está em tela — a lista de locais
  // só aparece depois de "Cadastrar por lugar de risco" (ver
  // PetStateService.startFromCompanyLocation).
  readonly showLocationPicker = signal(false);
  readonly riskAreaNames = riskAreaNames;
  readonly riskAreaNr = riskAreaNr;
  readonly riskAreaPlain = riskAreaPlain;
  readonly plainChecklist = PLAIN_CHECKLIST;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Leva até o que falta na etapa e põe o cursor ali. */
  showMissing(selector: string): void {
    const found = this.host.nativeElement.querySelector(selector) as HTMLElement | null;
    if (!found) {
      // No modo guiado, lugar e unidade ficam na primeira tela.
      if (this.state.guided() && /local|unidade/.test(selector)) {
        this.state.stepIndex.set(0);
        this.state.guidedPage.set(0);
      }
      return;
    }
    found.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const field = found.matches('input, select, textarea, button')
      ? found
      : found.querySelector<HTMLElement>('input, select, textarea, button');
    field?.focus({ preventScroll: true });
  }

  fieldValue(name: WizardFieldName): string {
    return this.state.fields()[name];
  }

  onFieldChange(name: WizardFieldName, event: Event): void {
    const value = (
      event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    ).value;
    this.state.setField(name, value);
  }

  // ── Assinatura eletrônica (etapa "sig") ───────────────────────────
  readonly draftId = computed(() => this.state.draftId());
  readonly openingContentSnapshot = computed(() => this.state.openingContentSnapshot());

  readonly emitenteLabel = computed(() => {
    const user = this.state.session()?.user;
    return user?.name ? `${user.name} · ${user.email}` : 'Técnico responsável';
  });

  readonly executanteMember = computed(() => this.state.executorMember());
  readonly executanteLabel = computed(() => {
    const member = this.executanteMember();
    return member ? `${member.name} · mat. ${member.registration}` : 'Executante responsável';
  });

  // Mais de um membro na equipe: deixa escolher quem é o executante
  // responsável que assina (por padrão, o primeiro adicionado — ver
  // PetStateService.executorRegistration).
  readonly executorCandidates = computed(() => this.state.authorizedTeam());

  onExecutorRegistrationChange(event: Event): void {
    this.state.setExecutorRegistration((event.target as HTMLSelectElement).value);
  }

  onEmitenteSigned(signature: WorkPermitSignature): void {
    this.state.setTechnicianSigned(true);
    if (signature.geolocation) {
      this.state.setEmitenteCoordinates(
        `${signature.geolocation.lat.toFixed(6)}, ${signature.geolocation.lng.toFixed(6)}`,
      );
    }
  }

  onExecutanteSigned(): void {
    this.state.setExecutorSigned(true);
  }

  // Lista de um item: trocar de vigia recria o painel, sem herdar a assinatura.
  readonly watchSigners = computed(() => {
    const member = this.state.watchMember();
    return member ? [member] : [];
  });

  onWatchRegistrationChange(event: Event): void {
    this.state.setWatchRegistration((event.target as HTMLSelectElement).value);
  }

  onWatchSigned(): void {
    this.state.watchSigned.set(true);
  }

  /** Papéis em que a pessoa pode precisar assinar a abertura. */
  signsOpening(role: PetTeamRole): boolean {
    return role === 'equipe' || (role === 'vigia' && this.state.needsWatchSignature());
  }
}

/**
 * Por que a câmera não abriu, na linguagem de quem está em campo.
 *
 * getUserMedia só roda em contexto seguro — https, ou http em localhost.
 * Fora do celular do técnico acessando via IP da rede (não localhost), o
 * erro mais comum não é permissão negada, é o navegador nem oferecer a
 * API — daí o aviso específico sobre https, em vez de um genérico "sem
 * acesso à câmera" que mandaria a pessoa procurar a permissão errada.
 */
function qrCameraErrorMessage(err: unknown): string {
  const name = (err as { name?: string })?.name;
  if (name === 'NotAllowedError') {
    return 'Permissão da câmera negada. Libere o acesso à câmera nas configurações do navegador e tente de novo.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Nenhuma câmera encontrada neste aparelho.';
  }
  if (!window.isSecureContext) {
    return 'A câmera só funciona em conexão segura (https). Acessando por IP na rede, use um endereço https.';
  }
  return 'Não foi possível abrir a câmera agora. Tente de novo.';
}
