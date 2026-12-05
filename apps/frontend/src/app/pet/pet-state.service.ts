import { Injectable, WritableSignal, computed, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AtmosphereAlert,
  Badge,
  ChecklistAnswer,
  ChecklistCustomItem,
  Company,
  CompanyLocation,
  CriticalAlert,
  EmergencyContact,
  FireWatchRound,
  GAS_LIMITS,
  GasKey,
  GasReading,
  Pet,
  PetTeamMember,
  PetTeamRole,
  RiskAreaId,
  TeamMember,
  WorkTeam,
  WizardStepId,
  buildChecklistGroups,
  emptyFireWatchRounds,
  gasViolationMessage,
  petStatusView,
  requiresGasMonitoring,
  riskAreaNrs,
  stepsFor,
  teamMemberToBadge,
  isGasWithinLimit,
} from './pet-mock-data';
import {
  OpenAlarm, CreateWorkPermitPayload, WorkPermitsApiService } from './services/work-permits-api.service';
import { WorkPermitSignature } from './services/work-permit-signatures-api.service';
import { PinCodeDelivery, PinProof, TeamMembersApiService, UpdateTeamMemberPayload } from './services/team-members-api.service';
import {
  CompanyLocationsApiService,
  CreateCompanyLocationPayload,
  UpdateCompanyLocationPayload,
} from './services/company-locations-api.service';
import { CompaniesApiService, CompanyPayload, WorkTeamsApiService } from './services/registry-api.service';
import {
  CreateEmergencyContactPayload,
  EmergencyContactsApiService,
  UpdateEmergencyContactPayload,
} from './services/emergency-contacts-api.service';
import { ActiveEvacuation, EvacuationApiService } from './services/evacuation-api.service';
import { Permission, roleCan } from './permissions';
import {
  ChecklistItemsApiService,
  CreateChecklistItemPayload,
  UpdateChecklistItemPayload,
} from './services/checklist-items-api.service';
import { computeValidUntil, documentProblems, isExpired, NOT_APPLICABLE_KEYS, teamCompositionProblem, needsO2Cause } from './emission-rules';
import { AuthApiService, AuthenticatedUser, LoginResult } from './services/auth-api.service';
import { AuthTokenService } from './services/auth-token.service';
import { DeviceAuthService, BiometricEnrollment } from './services/device-auth.service';
import { dataUrlToBlob } from './site-photo';
import { PetDraft, loadDraft, removeDraft, saveDraft } from './pet-draft';
import { GuidedPage, guidedPages } from './guided/guided-flow';
import { HazardMark, HazardMarks, areaHazardProblem, confirmedHazards } from './hazards';
import { type EmitterStatus } from './services/work-permits-api.service';
import { requestSandboxExit } from '../sandbox/sandbox-exit';
import { isSandboxActive, sessionStorageKey } from '../sandbox/sandbox-flag';
import { startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser';

export type PortalRole =
  | 'tecnico'
  | 'gestor'
  | 'equipe'
  | 'empresas'
  | 'equipes'
  | 'locais'
  | 'brigada'
  | 'checklist'
  | 'usuarios'
  | 'grupos';
export type TechnicianScreen =
  'login' | 'home' | 'nova' | 'emitida' | 'detalhe';
export type HomeTab = 'abertas' | 'fechadas';
export type AuthPhase = 'idle' | 'scan' | 'ok';
/** Como o técnico está entrando: biometria nativa do aparelho ou e-mail e senha. */
export type AuthMethod = 'biometria' | 'senha';

interface WizardFields {
  descricao: string;
  tipo: string;
  inicio: string;
  fim: string;
  local: string;
  unidade: string;
}

const EMPTY_FIELDS: WizardFields = {
  descricao: '',
  tipo: 'Manutenção corretiva',
  inicio: '',
  fim: '',
  local: '',
  unidade: '',
};

// O sandbox usa outra chave: nunca toca a sessão do sistema de verdade.
const SESSION_KEY = sessionStorageKey();

type StoredSession = LoginResult;

/** Lê o `exp` (segundos) do JWT, ou null se o token não for decodificável. */
function jwtExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

/**
 * Sessão guardada na aba (sessionStorage): sobrevive ao reload, mas some ao
 * fechar a aba — aparelho compartilhado não fica logado para o próximo.
 * Token expirado ou ilegível é descartado.
 */
function restoreSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    const exp = parsed?.accessToken ? jwtExpiry(parsed.accessToken) : null;
    if (!parsed?.user || exp === null || exp * 1000 <= Date.now()) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function persistSession(session: StoredSession | null): void {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // armazenamento indisponível: vale só para a memória desta aba
  }
}

export interface AdvanceProblem {
  text: string;
  /** Seletor CSS, dentro do assistente, do que precisa de atenção. */
  target: string;
}

const GUIDED_KEY = 'pitantech.pet.guided';

function readGuidedPreference(): boolean {
  try {
    return localStorage.getItem(GUIDED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeGuidedPreference(on: boolean): void {
  try {
    localStorage.setItem(GUIDED_KEY, on ? '1' : '0');
  } catch {
    // vale só nesta aba
  }
}

@Injectable({ providedIn: 'root' })
export class PetStateService {
  readonly role = signal<PortalRole>('tecnico');

  // ── Alerta e evacuação ──────────────────────────────────────────────
  // Vive aqui (não num componente) para ficar disponível em qualquer tela —
  // trocar de aba (técnico/gestor/funcionários) não deve fechar o alerta
  // de uma evacuação em curso nem perder o resultado do envio.
  readonly evacuating = signal(false);

  // Acompanha o disparo de SMS/WhatsApp pra brigada (ver EvacuationModule
  // no back-end) — substituiu a sirene sonora local, que só quem estivesse
  // com o navegador aberto e o som ligado ouvia.
  readonly evacuationAlertId = signal<string | null>(null);
  readonly evacuationStatusLink = signal<string | null>(null);
  readonly evacuationContactsNotified = signal(0);
  // 'error' é a chamada em si não ter completado (rede/sessão) — nesse
  // caso `evacuationContactsNotified` nunca chega a ser atualizado, então
  // precisa de um estado próprio, senão a tela diria "nenhum contato
  // cadastrado" mesmo quando existem e só não foi possível perguntar.
  // 'failed' é a chamada ter completado mas nenhum envio individual ter
  // ido (ex. Twilio configurado, mas rejeitando as mensagens).
  readonly evacuationNotifyState = signal<
    'sending' | 'sent' | 'failed' | 'not_configured' | 'error' | null
  >(null);

  readonly alarmedPets = computed(() =>
    this.pets().filter((p) => p.alarm && p.status !== 'fechada'),
  );
  readonly hasAlert = computed(() => this.alarmedPets().length > 0);
  readonly alertText = computed(() => {
    const pet = this.alarmedPets()[0];
    if (!pet) return '';
    const alert = pet.atmosphereAlerts?.[0];
    if (alert) return `${pet.id} · ${pet.location} · ${alert.message}`;
    if (!pet.gas) return '';
    // Sem atmosphereAlerts registrado, descreve o alarme pela leitura atual.
    return `${pet.id} · ${pet.location} · H₂S em ${pet.gas.h2s.toFixed(1)} ppm, acima do limite de 8 ppm.`;
  });

  // PET explicitamente escolhida ao acionar a evacuação (ver o seletor no
  // painel de gestão) — sem escolha explícita, cai no primeiro alarme
  // (comportamento antigo, ainda usado pelo botão de pânico sempre visível
  // no topo, que aciona sem passar por um seletor).
  readonly evacuationPetId = signal<string | null>(null);
  readonly evacuationPet = computed(() => {
    const id = this.evacuationPetId();
    if (id) return this.pets().find((p) => p.id === id) ?? null;
    return this.alarmedPets()[0] ?? null;
  });
  readonly evacText = computed(() => {
    const pet = this.evacuationPet();
    if (!pet) return 'Retirada imediata das frentes de trabalho ativas.';
    return `${pet.id} · ${pet.location} · ${riskAreaNrs(pet.areas)}. Atmosfera fora do limite: retirada imediata da frente de trabalho.`;
  });

  async triggerEvacuation(petId?: string): Promise<void> {
    this.evacuationPetId.set(petId ?? null);
    this.evacuating.set(true);
    this.evacuationAlertId.set(null);
    this.evacuationStatusLink.set(null);
    this.evacuationContactsNotified.set(0);
    this.evacuationNotifyState.set('sending');
    try {
      const result = await firstValueFrom(this.evacuationApi.trigger(petId ?? null));
      this.evacuationAlertId.set(result.alertId);
      this.evacuationStatusLink.set(result.statusUrl);
      this.evacuationContactsNotified.set(result.contactsNotified);
      const anyConfigured = result.deliveries.some(
        (d) => d.sms !== 'not_configured' || d.whatsapp !== 'not_configured',
      );
      const anySent = result.deliveries.some((d) => d.sms === 'sent' || d.whatsapp === 'sent');
      this.evacuationNotifyState.set(!anyConfigured ? 'not_configured' : anySent ? 'sent' : 'failed');
    } catch {
      this.evacuationNotifyState.set('error');
    }
  }

  // Seletor "qual PET está sendo evacuada", compartilhado pelos dois
  // pontos de acionamento — o botão sempre visível na sidebar/topbar do
  // shell e o banner de alerta atmosférico do painel de gestão — para que
  // escolher a PET certa nunca dependa de por onde a evacuação foi
  // acionada.
  readonly evacuationPickerOpen = signal(false);
  readonly selectedEvacuationPetId = signal<string | null>(null);
  readonly evacuationCandidates = computed(() =>
    [...this.openPets()]
      .sort((a, b) => Number(!!b.alarm) - Number(!!a.alarm))
      .map((pet) => ({ pet, status: petStatusView(pet) })),
  );

  openEvacuationPicker(): void {
    const firstAlarmed = this.alarmedPets()[0];
    this.selectedEvacuationPetId.set(firstAlarmed?.id ?? this.evacuationCandidates()[0]?.pet.id ?? null);
    this.evacuationPickerOpen.set(true);
  }

  closeEvacuationPicker(): void {
    this.evacuationPickerOpen.set(false);
  }

  selectEvacuationPet(id: string): void {
    this.selectedEvacuationPetId.set(id);
  }

  confirmEvacuationPet(): void {
    const id = this.selectedEvacuationPetId();
    if (!id) return;
    this.triggerEvacuation(id);
    this.evacuationPickerOpen.set(false);
  }

  // Alertas abertos que quem pode encerrar enxerga, inclusive os disparados
  // em outros aparelhos (um porteiro dispara; admin, gestor ou técnico encerra).
  readonly openEvacuations = signal<ActiveEvacuation[]>([]);

  async refreshOpenEvacuations(): Promise<void> {
    if (!this.can('evacuacao.encerrar')) {
      this.openEvacuations.set([]);
      return;
    }
    try {
      this.openEvacuations.set(await firstValueFrom(this.evacuationApi.active()));
    } catch {
      // mantém a lista como está
    }
  }

  async resolveOpenEvacuation(alertId: string): Promise<void> {
    try {
      await firstValueFrom(this.evacuationApi.resolve(alertId));
    } finally {
      await this.refreshOpenEvacuations();
    }
  }

  async finishEvacuation(): Promise<void> {
    // Quem não pode encerrar só fecha a própria tela: o alerta segue aberto.
    const alertId = !this.session() || this.can('evacuacao.encerrar') ? this.evacuationAlertId() : null;
    this.evacuating.set(false);
    this.evacuationPetId.set(null);
    this.evacuationAlertId.set(null);
    this.evacuationStatusLink.set(null);
    this.evacuationNotifyState.set(null);
    this.evacuationContactsNotified.set(0);
    if (alertId) {
      try {
        await firstValueFrom(this.evacuationApi.resolve(alertId));
      } catch {
        // best-effort — a página pública só deixa de mostrar "encerrada",
        // o encerramento local já valeu.
      }
      await this.refreshOpenEvacuations();
    }
  }

  // Estado inicial vazio; loadFromBackend() (chamado no constructor, se há sessão, e no login)
  // preenche com o conteúdo real da API assim que o back-end responde. Se a
  // chamada falhar (back-end fora do ar), as listas ficam vazias.
  readonly pets = signal<Pet[]>([]);
  readonly teamMembers = signal<TeamMember[]>([]);
  // Começa vazio até loadFromBackend() responder, e a tela de Locais/o
  // assistente mostram "nenhum local cadastrado ainda" nesse meio-tempo.
  readonly companyLocations = signal<CompanyLocation[]>([]);

  // Mesmo raciocínio de companyLocations: começa vazia até loadFromBackend()
  // responder.
  readonly emergencyContacts = signal<EmergencyContact[]>([]);

  // Cadastro de empresas e equipes a que os funcionários são vinculados.
  readonly companies = signal<Company[]>([]);
  readonly workTeams = signal<WorkTeam[]>([]);

  // Idem — itens de checklist que a empresa cadastrou além do mínimo fixo
  // de cada NR (ver checklistGroups mais abaixo e buildChecklistGroups em
  // pet-mock-data.ts).
  readonly customChecklistItems = signal<ChecklistCustomItem[]>([]);

  constructor(
    private readonly workPermitsApi: WorkPermitsApiService,
    private readonly teamMembersApi: TeamMembersApiService,
    private readonly companyLocationsApi: CompanyLocationsApiService,
    private readonly emergencyContactsApi: EmergencyContactsApiService,
    private readonly evacuationApi: EvacuationApiService,
    private readonly checklistItemsApi: ChecklistItemsApiService,
    private readonly companiesApi: CompaniesApiService,
    private readonly workTeamsApi: WorkTeamsApiService,
    private readonly authApi: AuthApiService,
    private readonly authToken: AuthTokenService,
    private readonly deviceAuth: DeviceAuthService,
  ) {
    setInterval(() => this.clock.set(Date.now()), 30_000);
    const restored = restoreSession();
    if (restored) {
      this.authToken.setToken(restored.accessToken);
      this.session.set(restored);
      this.screen.set('home');
      // Só com sessão: sem token toda rota protegida responde 401, então a
      // tela de login não deve disparar a carga (o login recarrega depois).
      this.loadFromBackend();
      this.refreshDraft();
    }
    // Token recusado pela API (expirado): volta ao login em vez de mostrar
    // telas vazias. Só vale se ainda há sessão — evita laço no próprio logout.
    // A sessão que expira não leva o rascunho junto; sair por vontade própria, sim.
    this.authToken.onUnauthorized(() => {
      if (this.session()) this.logout({ keepDraft: true });
    });
    const enrollment = this.deviceAuth.get();
    this.biometricEnrollment.set(enrollment);
    // Sem passkey cadastrada neste aparelho, a aba de e-mail/senha é o
    // caminho óbvio de primeiro acesso — evita abrir numa aba que só ia
    // explicar que não dá pra usá-la ainda.
    if (!enrollment) {
      this.authMethod.set('senha');
    }
  }

  private async loadFromBackend(): Promise<void> {
    void this.refreshOpenEvacuations();
    try {
      const pets = await firstValueFrom(this.workPermitsApi.findAll());
      if (pets.length > 0) this.pets.set(pets);
    } catch {
      // mantém a lista como está
    }
    try {
      const members = await firstValueFrom(this.teamMembersApi.findAll());
      if (members.length > 0) this.teamMembers.set(members);
    } catch {
      // mantém a lista como está
    }
    try {
      const locations = await firstValueFrom(this.companyLocationsApi.findAll());
      this.companyLocations.set(locations);
    } catch {
      // mantém a lista vazia
    }
    try {
      const contacts = await firstValueFrom(this.emergencyContactsApi.findAll());
      this.emergencyContacts.set(contacts);
    } catch {
      // mantém a lista vazia
    }
    try {
      this.companies.set(await firstValueFrom(this.companiesApi.findAll()));
    } catch {
      // mantém a lista vazia
    }
    try {
      this.workTeams.set(await firstValueFrom(this.workTeamsApi.findAll()));
    } catch {
      // mantém a lista vazia
    }
    try {
      const items = await firstValueFrom(this.checklistItemsApi.findAll());
      this.customChecklistItems.set(items);
    } catch {
      // mantém a lista vazia
    }
  }

  // Empresas e equipes não têm fallback local (diferente de locais): o
  // vínculo do funcionário precisa de um id real do servidor.
  async createCompany(payload: CompanyPayload & { name: string }): Promise<void> {
    const created = await firstValueFrom(this.companiesApi.create(payload));
    this.companies.update((list) => [...list, created]);
  }

  async updateCompany(id: string, payload: CompanyPayload): Promise<void> {
    const updated = await firstValueFrom(this.companiesApi.update(id, payload));
    this.companies.update((list) => list.map((c) => (c.id === id ? updated : c)));
    // O servidor propaga nome/terceiro da empresa aos funcionários dela.
    this.teamMembers.update((list) =>
      list.map((m) =>
        m.companyId === id ? { ...m, company: updated.name, isThirdParty: updated.isThirdParty } : m,
      ),
    );
  }

  async deleteCompany(id: string): Promise<void> {
    await firstValueFrom(this.companiesApi.remove(id));
    this.companies.update((list) => list.filter((c) => c.id !== id));
  }

  async createWorkTeam(payload: { companyId: string; name: string }): Promise<void> {
    const created = await firstValueFrom(this.workTeamsApi.create(payload));
    this.workTeams.update((list) => [...list, created]);
  }

  async updateWorkTeam(id: string, name: string): Promise<void> {
    const updated = await firstValueFrom(this.workTeamsApi.update(id, { name }));
    this.workTeams.update((list) => list.map((t) => (t.id === id ? updated : t)));
  }

  async deleteWorkTeam(id: string): Promise<void> {
    await firstValueFrom(this.workTeamsApi.remove(id));
    this.workTeams.update((list) => list.filter((t) => t.id !== id));
  }

  async registerTeamMember(member: TeamMember): Promise<void> {
    try {
      const created = await firstValueFrom(this.teamMembersApi.create(member));
      this.teamMembers.update((list) => [...list, created]);
    } catch {
      this.teamMembers.update((list) => [...list, member]);
    }
  }

  /**
   * Cadastro de local (tela "Locais"): qualquer sessão real pode criar,
   * mesma exigência de registerTeamMember — só login, sem papel específico.
   * Fallback local se a API falhar, pelo mesmo motivo: um cadastro que
   * "sumiu" sem aviso seria pior que um cadastro que só não persistiu.
   */
  async registerCompanyLocation(location: CreateCompanyLocationPayload): Promise<void> {
    try {
      const created = await firstValueFrom(this.companyLocationsApi.create(location));
      this.companyLocations.update((list) => [...list, created]);
    } catch {
      this.companyLocations.update((list) => [...list, { ...location, id: `local-${Date.now()}` }]);
    }
  }

  /**
   * Exige sessão real de admin/gestor (ver RolesGuard no back-end) — ao
   * contrário de registerCompanyLocation(), não há fallback local aqui
   * pelo mesmo motivo de updateTeamMember(): editar sem persistir
   * esconderia do usuário que a mudança não pegou.
   */
  async updateCompanyLocation(id: string, patch: UpdateCompanyLocationPayload): Promise<void> {
    const updated = await firstValueFrom(this.companyLocationsApi.update(id, patch));
    this.companyLocations.update((list) => list.map((l) => (l.id === id ? updated : l)));
  }

  async deleteCompanyLocation(id: string): Promise<void> {
    await firstValueFrom(this.companyLocationsApi.remove(id));
    this.companyLocations.update((list) => list.filter((l) => l.id !== id));
  }

  // Mesmo padrão de registerCompanyLocation: qualquer sessão real pode
  // cadastrar um contato de brigada, com fallback local se a API falhar.
  async registerEmergencyContact(contact: CreateEmergencyContactPayload): Promise<void> {
    try {
      const created = await firstValueFrom(this.emergencyContactsApi.create(contact));
      this.emergencyContacts.update((list) => [...list, created]);
    } catch {
      this.emergencyContacts.update((list) => [...list, { ...contact, id: `local-${Date.now()}` }]);
    }
  }

  async updateEmergencyContact(id: string, patch: UpdateEmergencyContactPayload): Promise<void> {
    const updated = await firstValueFrom(this.emergencyContactsApi.update(id, patch));
    this.emergencyContacts.update((list) => list.map((c) => (c.id === id ? updated : c)));
  }

  async deleteEmergencyContact(id: string): Promise<void> {
    await firstValueFrom(this.emergencyContactsApi.remove(id));
    this.emergencyContacts.update((list) => list.filter((c) => c.id !== id));
  }

  // Mesmo padrão de registerEmergencyContact: qualquer sessão real pode
  // cadastrar um item de checklist, com fallback local se a API falhar.
  async registerChecklistItem(item: CreateChecklistItemPayload): Promise<void> {
    try {
      const created = await firstValueFrom(this.checklistItemsApi.create(item));
      this.customChecklistItems.update((list) => [...list, created]);
    } catch {
      this.customChecklistItems.update((list) => [...list, { ...item, id: `local-${Date.now()}` }]);
    }
  }

  async updateChecklistItem(id: string, patch: UpdateChecklistItemPayload): Promise<void> {
    const updated = await firstValueFrom(this.checklistItemsApi.update(id, patch));
    this.customChecklistItems.update((list) => list.map((i) => (i.id === id ? updated : i)));
  }

  async deleteChecklistItem(id: string): Promise<void> {
    await firstValueFrom(this.checklistItemsApi.remove(id));
    this.customChecklistItems.update((list) => list.filter((i) => i.id !== id));
  }

  /**
   * Exige sessão real (ver canManageTeam) — o back-end recusa com 401/403
   * sem o JWT de admin/gestor. Erros ficam para o chamador tratar; ao
   * contrário de registerTeamMember(), não há fallback local aqui, porque
   * "editar sem persistir" esconderia do usuário que a mudança não pegou.
   */
  async updateTeamMember(registration: string, patch: UpdateTeamMemberPayload): Promise<void> {
    const updated = await firstValueFrom(this.teamMembersApi.update(registration, patch));
    this.teamMembers.update((list) =>
      list.map((m) => (m.registration === registration ? updated : m)),
    );
  }

  async deleteTeamMember(registration: string): Promise<void> {
    await firstValueFrom(this.teamMembersApi.remove(registration));
    this.teamMembers.update((list) => list.filter((m) => m.registration !== registration));
  }

  // O PIN vai com o código enviado ao funcionário ou, por exceção de
  // admin/gestor, com o motivo. Exige sessão real (RolesGuard no back-end) — sem
  // fallback local em modo demonstração, pelo mesmo motivo de
  // updateTeamMember(): um PIN que parece definido mas nunca chegou ao
  // servidor falharia silenciosamente na hora de assinar de verdade.
  async setTeamMemberPin(registration: string, pin: string, proof: PinProof): Promise<void> {
    await firstValueFrom(this.teamMembersApi.setPin(registration, pin, proof));
  }

  sendTeamMemberPinCode(registration: string, channel: 'sms' | 'whatsapp'): Promise<PinCodeDelivery> {
    return firstValueFrom(this.teamMembersApi.sendPinCode(registration, channel));
  }

  // ── Técnico: navegação e autenticação ──────────────────────────────
  readonly screen = signal<TechnicianScreen>('login');
  readonly authPhase = signal<AuthPhase>('idle');
  readonly homeTab = signal<HomeTab>('abertas');
  readonly detailPetId = signal<string | null>(null);
  readonly emittedPetId = signal<string | null>(null);

  // "Nova medição" na tela de detalhe: leitura manual pós-emissão, mesmo
  // modelo da etapa 3 do assistente — sem sensor conectado.
  readonly measurementDialogOpen = signal(false);
  readonly measurementGasInputs = signal<Record<GasKey, string>>({
    o2: '',
    co: '',
    h2s: '',
    lel: '',
  });

  readonly measurementGasReadingComplete = computed(() => {
    const inputs = this.measurementGasInputs();
    return (['o2', 'co', 'h2s', 'lel'] as GasKey[]).every(
      (k) => inputs[k].trim() !== '' && !Number.isNaN(Number(inputs[k])),
    );
  });

  readonly measurementO2Cause = signal('');
  // Com algum gás fora do limite a leitura é o alarme e entra sem causa.
  readonly measurementO2CauseNeeded = computed(() => {
    if (!this.measurementGasReadingComplete()) return false;
    const pet = this.pets().find((p) => p.id === this.detailPetId());
    if (!pet || !requiresGasMonitoring(pet.areas)) return false;
    const inputs = this.measurementGasInputs();
    const keys: GasKey[] = ['o2', 'co', 'h2s', 'lel'];
    return keys.every((k) => isGasWithinLimit(k, Number(inputs[k]))) && needsO2Cause(Number(inputs.o2));
  });
  readonly measurementReady = computed(
    () => this.measurementGasReadingComplete() && (!this.measurementO2CauseNeeded() || !!this.measurementO2Cause().trim()),
  );

  readonly openPets = computed(() =>
    this.pets().filter((p) => p.status !== 'fechada'),
  );
  readonly closedPets = computed(() =>
    this.pets().filter((p) => p.status === 'fechada'),
  );
  readonly visiblePets = computed(() =>
    this.homeTab() === 'abertas' ? this.openPets() : this.closedPets(),
  );

  // ── Wizard "Nova PET" ───────────────────────────────────────────────
  readonly selectedAreas = signal<RiskAreaId[]>([]);
  readonly stepIndex = signal(0);
  // Modo guiado: a mesma PET e as mesmas travas, uma pergunta por tela. A
  // escolha fica no aparelho; `guidedPage` é a tela dentro da etapa atual.
  readonly guided = signal(readGuidedPreference());
  readonly guidedPage = signal(0);

  setGuided(on: boolean): void {
    this.guided.set(on);
    this.guidedPage.set(0);
    writeGuidedPreference(on);
  }
  readonly fields = signal<WizardFields>({ ...EMPTY_FIELDS });
  readonly checklistState = signal<Record<string, ChecklistAnswer>>({});
  // Leitura do detector portátil digitada manualmente pelo técnico — não há
  // simulação automática nem pareamento de aparelho, conforme a PET física.
  readonly gasInputs = signal<Record<GasKey, string>>({
    o2: '',
    co: '',
    h2s: '',
    lel: '',
  });
  readonly ventilationOn = signal(false);
  readonly gasReadingsLog = signal<{ time: string; text: string }[]>([]);
  readonly currentBadge = signal<Badge | null>(null);
  // Alternativa à leitura de crachá: buscar o funcionário já cadastrado
  // pelo nome ou matrícula e selecioná-lo — cai no mesmo `currentBadge`
  // (convertido pelo mesmo formato), então o preview e o botão de confirmar
  // continuam funcionando iguais para as duas origens.
  readonly employeeSearchQuery = signal('');
  readonly employeeSearchResults = computed(() => {
    const q = this.employeeSearchQuery().trim().toLowerCase();
    if (!q) return [];
    return this.teamMembers().filter(
      (m) => m.name.toLowerCase().includes(q) || m.registration.includes(q),
    ).slice(0, 6);
  });
  readonly authorizedTeam = signal<Badge[]>([]);

  /**
   * Empresa(s) executante(s): deduzida(s) das empresas cadastradas dos
   * funcionários da equipe autorizada — não é mais digitada no assistente.
   */
  readonly executingCompanies = computed(() => {
    const registrations = new Set(this.authorizedTeam().map((b) => b.registration));
    const names = this.teamMembers()
      .filter((m) => registrations.has(m.registration))
      .map((m) => m.company)
      .filter(Boolean);
    return [...new Set(names)].sort((a, b) => a.localeCompare(b)).join(', ');
  });
  // Vigia e resgatistas: papéis próprios na PET física (blocos de
  // identificação separados da equipe que executa o serviço), preenchidos
  // pela mesma leitura de crachá usada para a equipe.
  readonly vigiaTeam = signal<Badge[]>([]);
  readonly resgateTeam = signal<Badge[]>([]);
  // Qual dos 3 campos (técnico/vigia/socorrista) está com o painel de
  // adicionar aberto — nunca mais de um por vez, então basta um único
  // `currentBadge`/busca compartilhados entre eles.
  readonly addingRole = signal<PetTeamRole | null>(null);
  readonly fireWatchRounds = signal<FireWatchRound[]>(emptyFireWatchRounds());
  readonly technicianSigned = signal(false);
  readonly executorSigned = signal(false);
  readonly watchSigned = signal(false);

  // ── Perigos e medidas de controle ─────────────────────────────────
  readonly hazardMarks = signal<HazardMarks>({});
  readonly hazards = computed(() => confirmedHazards(this.selectedAreas(), this.hazardMarks()));

  toggleHazard(id: string): void {
    this.hazardMarks.update((marks) => {
      const { [id]: current, ...others } = marks;
      return current ? others : { ...marks, [id]: { confirmed: false, hazard: '', control: '' } };
    });
  }

  updateHazard(id: string, patch: Partial<HazardMark>): void {
    this.hazardMarks.update((marks) => (marks[id] ? { ...marks, [id]: { ...marks[id], ...patch } } : marks));
  }

  // ── Causa do oxigênio fora de 20,9% ───────────────────────────────
  readonly o2Cause = signal('');
  readonly o2CauseNeeded = computed(() => {
    const raw = this.gasInputs().o2;
    if (!this.needsGasMonitoring() || raw.trim() === '' || Number.isNaN(Number(raw))) return false;
    return isGasWithinLimit('o2', Number(raw)) && needsO2Cause(Number(raw));
  });

  private o2CauseProblem(): AdvanceProblem | null {
    return this.o2CauseNeeded() && !this.o2Cause().trim()
      ? { text: 'O oxigênio está diferente de 20,9%. Diga o motivo.', target: '[data-o2cause]' }
      : null;
  }

  // Se quem está logado pode liberar espaço confinado; null enquanto não se sabe
  // (o servidor confere de qualquer forma).
  readonly emitterStatus = signal<EmitterStatus | null>(null);
  readonly emitterProblem = computed(() =>
    this.selectedAreas().includes('confinado') ? this.emitterStatus()?.problem ?? null : null,
  );

  // ── Assinatura eletrônica (abertura) ──────────────────────────────
  // Id que amarra as assinaturas de emitente/executante umas às outras e,
  // depois, à PET criada — gerado de novo a cada "Nova PET" (ver
  // startNewPet()). Precisa existir antes da PET (que só ganha id real na
  // criação), daí um id à parte gerado no front-end.
  readonly draftId = signal<string>(crypto.randomUUID());

  // Coordenada capturada pelo painel de assinatura do emitente (best-effort
  // — ausente se a geolocalização foi negada/indisponível), usada como
  // `coordinates` da PET. Substitui a coordenada fake que existia antes.
  readonly emitenteCoordinates = signal<string | null>(null);

  setEmitenteCoordinates(value: string | null): void {
    this.emitenteCoordinates.set(value);
  }

  // `date`/`start` da PET são capturados uma única vez, ao entrar na etapa
  // de assinatura — não recalculados a cada requisição (options/verify de
  // cada signatário, depois a criação em si), porque o back-end recalcula o
  // hash do conteúdo assinado a cada uma dessas chamadas e exige que bata;
  // um relógio "agora" diferente em cada chamada quebraria essa conferência
  // sem que o conteúdo tivesse realmente mudado.
  private readonly openingTimestamp = signal<{ date: string; start: string } | null>(null);

  ensureOpeningTimestamp(): void {
    if (this.openingTimestamp()) return;
    const now = new Date();
    this.openingTimestamp.set({
      date: now.toISOString().slice(0, 10),
      start: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    });
  }

  // Qual membro já adicionado à equipe é o "executante responsável" que
  // assina a abertura — por padrão o primeiro adicionado; a pessoa pode
  // trocar via setExecutorRegistration() se houver mais de um. Recalcula
  // sozinho se a escolhida for removida da equipe.
  private readonly executorRegistrationOverride = signal<string | null>(null);
  readonly executorRegistration = computed<string | null>(() => {
    const team = this.authorizedTeam();
    const override = this.executorRegistrationOverride();
    if (override && team.some((b) => b.registration === override)) return override;
    return team[0]?.registration ?? null;
  });
  readonly executorMember = computed<Badge | null>(() => {
    const registration = this.executorRegistration();
    return registration ? this.authorizedTeam().find((b) => b.registration === registration) ?? null : null;
  });

  setExecutorRegistration(registration: string): void {
    this.executorRegistrationOverride.set(registration);
    this.executorSigned.set(false);
  }

  // Qual vigia assina a abertura: o primeiro que consegue, salvo escolha.
  private readonly watchRegistrationOverride = signal<string | null>(null);
  readonly watchMember = computed<Badge | null>(() => {
    const team = this.vigiaTeam();
    const override = this.watchRegistrationOverride();
    return (
      team.find((b) => b.registration === override) ??
      team.find((b) => !this.cannotSign(b.registration)) ??
      team[0] ??
      null
    );
  });
  readonly needsWatchSignature = computed(() => this.selectedAreas().includes('confinado'));

  setWatchRegistration(registration: string): void {
    this.watchRegistrationOverride.set(registration);
    this.watchSigned.set(false);
  }

  // Snapshot canônico do que está sendo assinado na abertura — exatamente
  // os mesmos campos que WorkPermitsService.buildOpeningSnapshot() recorta
  // do corpo recebido no back-end (ver opening-snapshot.ts); os dois lados
  // precisam concordar byte a byte, senão o hash não bate e o back-end
  // rejeita a criação com 409 mesmo sem nada ter mudado de verdade.
  readonly openingContentSnapshot = computed<Record<string, unknown>>(() => {
    const fields = this.fields();
    const timestamp = this.openingTimestamp();
    const team: PetTeamMember[] = [
      ...this.badgesToTeam(this.authorizedTeam(), 'equipe'),
      ...this.badgesToTeam(this.vigiaTeam(), 'vigia'),
      ...this.badgesToTeam(this.resgateTeam(), 'resgate'),
    ];
    return {
      areas: this.selectedAreas(),
      location: fields.local || 'Local não informado',
      unit: fields.unidade || 'Não informada',
      teamSize: team.length,
      date: timestamp?.date ?? '',
      start: timestamp?.start ?? '',
      gas: this.needsGasMonitoring() ? this.liveGas() : null,
      criticalAlerts: this.criticalAlerts(),
      team,
      // Telefone da empresa deixou de ser digitado; o campo segue no formato
      // do back-end (PETs antigas) e vai sempre nulo.
      companyPhone: null,
      description: fields.descricao || null,
      serviceType: fields.tipo || null,
      executingCompany: this.executingCompanies() || null,
      plannedStart: fields.inicio || null,
      plannedEnd: fields.fim || null,
      checklist: this.checklistState(),
      // Rondas de vigia só existem de verdade em trabalho a quente (NR-18),
      // que não é uma área de risco selecionável hoje — sempre vazio, mas
      // precisa ser `[]` (não `undefined`) pra bater com o que o back-end
      // recompõe em buildOpeningSnapshot() (`dto.fireWatchRounds ?? []`).
      fireWatchRounds: [] as unknown[],
      hazards: this.hazards(),
      o2Cause: this.o2CauseNeeded() ? this.o2Cause().trim() || null : null,
    };
  });

  readonly finishingPet = signal(false);
  readonly finishPetError = signal<string | null>(null);

  // Foto do ponto de entrada anexada na etapa de checklist — só existe
  // durante o preenchimento do assistente, como as assinaturas.
  readonly sitePhoto = signal<string | null>(null);

  // Envio da foto depois que a PET já foi emitida. A emissão nunca falha por
  // causa da foto (as assinaturas já estão valendo) — se o envio falhar, a
  // tela de "PET emitida" avisa e oferece tentar de novo.
  readonly photoUploadState = signal<'sending' | 'ok' | 'failed' | null>(null);

  setSitePhoto(dataUrl: string | null): void {
    this.sitePhoto.set(dataUrl);
  }

  // Liberações com ressalva: funcionário com documentação vencida foi
  // admitido mesmo assim, por decisão do técnico. Fica visível durante o
  // assistente e vai junto no registro da PET (ver finishPet()).
  readonly criticalAlerts = signal<CriticalAlert[]>([]);

  readonly steps = computed<WizardStepId[]>(() =>
    stepsFor(this.selectedAreas()),
  );
  readonly currentStep = computed<WizardStepId | undefined>(
    () => this.steps()[this.stepIndex()],
  );
  readonly needsGasMonitoring = computed(() =>
    requiresGasMonitoring(this.selectedAreas()),
  );

  readonly liveGas = computed<GasReading>(() => {
    const inputs = this.gasInputs();
    const num = (v: string) =>
      v.trim() === '' || Number.isNaN(Number(v)) ? 0 : Number(v);
    return {
      o2: num(inputs.o2),
      co: num(inputs.co),
      h2s: num(inputs.h2s),
      lel: num(inputs.lel),
    };
  });

  readonly gasReadingComplete = computed(() => {
    const inputs = this.gasInputs();
    return (['o2', 'co', 'h2s', 'lel'] as GasKey[]).every(
      (k) => inputs[k].trim() !== '' && !Number.isNaN(Number(inputs[k])),
    );
  });

  // Checklist bloqueante — mesmo princípio da atmosfera fora do limite
  // (ver canAdvance()): item sem resposta ou marcado NÃO significa uma
  // condição de segurança não atendida, e emitir a PET assim faria a
  // permissão em papel mentir sobre o que foi de fato conferido. É
  // literalmente o texto do Anexo II da NR-33 ("a entrada deve ser
  // proibida se algum campo não for preenchido ou contiver a marca
  // 'não'"), mas vale pro checklist inteiro (EPI + todas as áreas
  // selecionadas), não só pros itens da NR-33 — a etapa é uma só.
  readonly checklistGroups = computed(() =>
    buildChecklistGroups(this.selectedAreas(), this.customChecklistItems()),
  );
  readonly checklistUnansweredCount = computed(() => {
    const answers = this.checklistState();
    return this.checklistGroups().reduce(
      (count, group) =>
        count + group.items.filter((item) => !(item.key in answers)).length,
      0,
    );
  });
  readonly checklistNaoCount = computed(
    () => Object.values(this.checklistState()).filter((a) => a === 'nao').length,
  );
  readonly checklistBlocked = computed(
    () => this.checklistUnansweredCount() > 0 || this.checklistNaoCount() > 0,
  );

  setRole(role: PortalRole): void {
    void this.refreshOpenEvacuations();
    this.role.set(role);
  }

  // ── Biometria nativa do aparelho (WebAuthn) ──────────────────────────
  // Face ID/Touch ID/Windows Hello/impressão digital — a chave privada
  // nunca sai do hardware seguro do aparelho; o servidor só guarda a chave
  // pública e verifica a assinatura de cada tentativa de login (ver
  // WebAuthnCredential no back-end). Só facilita a entrada de quem já tem
  // conta: cadastrar uma passkey exige sessão real (ver
  // confirmBiometricEnrollment). Sem `allowCredentials` nas opções de
  // login (ver AuthService.getLoginOptions no back-end), é o próprio
  // aparelho quem oferece a passkey certa — não é preciso digitar nada
  // antes de tentar.
  readonly biometricEnrollment = signal<BiometricEnrollment | null>(null);
  readonly biometricAuthError = signal<string | null>(null);
  readonly hasBiometricEnrollment = computed(() => this.biometricEnrollment() !== null);

  async startBiometricLogin(): Promise<void> {
    if (this.authPhase() !== 'idle') return;
    this.biometricAuthError.set(null);
    this.authPhase.set('scan');
    try {
      const { options, challengeId } = await firstValueFrom(
        this.authApi.getBiometricLoginOptions(),
      );
      const response = await startAuthentication({ optionsJSON: options });
      const result = await firstValueFrom(
        this.authApi.verifyBiometricLogin(challengeId, response),
      );
      this.startSession(result);
      this.authToken.setToken(result.accessToken);
      // loadFromBackend() já rodou uma vez no construtor, sem token —
      // tudo que exige sessão (pets, funcionários, locais, brigada) tinha
      // voltado 401 e ficado vazio. Com o token de verdade em
      // mãos agora, busca de novo pra trocar isso pelos dados reais do
      // tenant.
      this.loadFromBackend();
      this.authPhase.set('ok');
      setTimeout(() => {
        this.authPhase.set('idle');
        this.screen.set('home');
      }, 500);
    } catch (err) {
      this.authPhase.set('idle');
      this.biometricAuthError.set(biometricErrorMessage(err));
    }
  }

  // ── Cadastro de biometria (opt-in, após login real) ──────────────────
  readonly enrollPromptOpen = signal(false);
  readonly enrolling = signal(false);
  readonly enrollError = signal<string | null>(null);

  async confirmBiometricEnrollment(): Promise<void> {
    if (this.enrolling()) return;
    this.enrolling.set(true);
    this.enrollError.set(null);
    try {
      const options = await firstValueFrom(this.authApi.getBiometricRegistrationOptions());
      const response = await startRegistration({ optionsJSON: options });
      await firstValueFrom(this.authApi.verifyBiometricRegistration(response));
      const enrollment: BiometricEnrollment = {
        credentialId: response.id,
        userLabel: this.session()?.user.email ?? '',
      };
      this.deviceAuth.save(enrollment);
      this.biometricEnrollment.set(enrollment);
      this.enrollPromptOpen.set(false);
      this.screen.set('home');
    } catch (err) {
      this.enrollError.set(biometricErrorMessage(err));
    } finally {
      this.enrolling.set(false);
    }
  }

  skipBiometricEnrollment(): void {
    this.enrollPromptOpen.set(false);
    this.screen.set('home');
  }

  /**
   * Ação explícita de "esquecer" a biometria deste aparelho — diferente de
   * sair (ver logout), que deliberadamente não mexe na passkey, do mesmo
   * jeito que fechar a sessão num site não apaga o Face ID salvo dele.
   */
  async forgetBiometricEnrollment(): Promise<void> {
    const enrollment = this.biometricEnrollment();
    if (!enrollment) return;
    try {
      await firstValueFrom(this.authApi.forgetBiometricCredential(enrollment.credentialId));
    } catch {
      // Melhor esforço: mesmo se a chamada falhar, o aparelho esquece
      // localmente de qualquer jeito.
    }
    this.deviceAuth.clear();
    this.biometricEnrollment.set(null);
    if (this.authMethod() === 'biometria') {
      this.authMethod.set('senha');
    }
  }

  // ── Login por e-mail e senha ────────────────────────────────────────
  // Chama o AuthModule do back-end (`POST /api/auth/login`), que valida a
  // credencial no banco e devolve o JWT.
  readonly authMethod = signal<AuthMethod>('biometria');
  readonly loginEmail = signal('');
  readonly loginPassword = signal('');
  readonly loginLoading = signal(false);
  readonly loginError = signal<string | null>(null);
  /** Sessão autenticada (JWT + usuário) enquanto o app estiver aberto. */
  readonly session = signal<{
    accessToken: string;
    user: AuthenticatedUser & { name: string; companyGroupName: string | null; branchName: string | null };
  } | null>(null);

  readonly canSubmitLogin = computed(
    () =>
      this.loginEmail().trim().length > 0 &&
      this.loginPassword().length > 0 &&
      !this.loginLoading(),
  );

  // Edição/exclusão de funcionários (NRs, vínculo) e o módulo inteiro de
  // Usuários (login, papel de acesso) exigem uma sessão real (JWT) com
  // papel de admin ou gestor — pouco importa se ela veio de e-mail/senha
  // ou de biometria nativa, as duas passam pelo mesmo back-end. O
  // back-end aplica a mesma regra (RolesGuard em cada rota); isto é só
  // para a UI não oferecer um botão/aba que a API vai recusar.
  /** Permissão da sessão atual (ver pet/permissions.ts). */
  can(permission: Permission): boolean {
    return roleCan(this.session()?.user.role, permission);
  }

  /**
   * Alçada de verdade sobre o cadastro — a que o back-end também exige.
   *
   * Não afrouxa fora de sessão, de propósito: é o que decide se a aba
   * Usuários aparece e o que o servidor vai aceitar. Para a edição do
   * cadastro na tela, ver canEditRoster().
   */
  readonly canManageTeam = computed(() => {
    const role = this.session()?.user.role;
    return role === 'admin' || role === 'gestor' || role === 'platform-admin';
  });

  /**
   * A tela de Funcionários permite editar?
   *
   * Só com alçada real (admin/gestor) — a mesma que o back-end exige.
   *
   * Note que isto é permissão de interface, não de dados: quem decide o que
   * pode ser gravado no servidor é o back-end, que continua exigindo o JWT
   * com papel de admin ou gestor.
   */
  readonly canEditRoster = computed(() => this.canManageTeam());

  /**
   * Quem pode definir/alterar o PIN de assinatura (crachá + PIN) de um
   * funcionário (o técnico, só com o código enviado a ele) — mais permissivo
   * que canManageTeam() porque o back-end
   * também libera para 'tecnico' (ver TeamMembersController.setPin): é o
   * técnico em campo, não só admin/gestor, quem normalmente cadastra esse
   * PIN na hora de preparar a equipe pra assinar. Sem fallback de modo
   * demonstração — ver setTeamMemberPin().
   */
  readonly canSetTeamMemberPin = computed(() => {
    const role = this.session()?.user.role;
    return role === 'admin' || role === 'gestor' || role === 'tecnico' || role === 'platform-admin';
  });

  // Grupos de empresas/filiais (tenants) — só o platform-admin gerencia a
  // estrutura em si; ver a aba Grupos.
  readonly isPlatformAdmin = computed(
    () => this.session()?.user.role === 'platform-admin',
  );

  // Nome do tenant pra exibir na sidebar (ver PetShellComponent) — grupo
  // sozinho pra uma sessão que enxerga o grupo inteiro, "grupo · filial"
  // pra uma sessão restrita a uma filial. Nulo sem sessão real (facial) ou
  // pra platform-admin (não tem grupo próprio) — a sidebar cai no texto
  // fixo padrão nesses casos.
  readonly tenantLabel = computed(() => {
    const user = this.session()?.user;
    if (!user?.companyGroupName) return null;
    return user.branchName ? `${user.companyGroupName} · ${user.branchName}` : user.companyGroupName;
  });

  setAuthMethod(method: AuthMethod): void {
    this.authMethod.set(method);
    this.loginError.set(null);
  }

  setLoginEmail(value: string): void {
    this.loginEmail.set(value);
  }

  setLoginPassword(value: string): void {
    this.loginPassword.set(value);
  }

  async loginWithPassword(): Promise<void> {
    if (!this.canSubmitLogin()) return;
    this.loginLoading.set(true);
    this.loginError.set(null);
    try {
      const result = await firstValueFrom(
        this.authApi.login(this.loginEmail().trim(), this.loginPassword()),
      );
      this.startSession(result);
      this.authToken.setToken(result.accessToken);
      // Mesmo motivo do login por biometria: refaz a carga agora que há
      // um token de verdade, pra sair do vazio e mostrar os dados
      // reais do tenant.
      this.loadFromBackend();
      this.loginPassword.set('');
      // Sem passkey cadastrada neste aparelho ainda: oferece habilitar
      // antes de seguir pra home — a biometria nativa só facilita quem já
      // tem conta, então o primeiro acesso sempre passa por aqui.
      if (this.biometricEnrollment()) {
        this.screen.set('home');
      } else {
        this.enrollPromptOpen.set(true);
      }
    } catch (err) {
      // Sem atalho aqui: credencial não confere ou servidor fora do ar
      // significa não entrar.
      this.loginError.set(loginErrorMessage(err));
    } finally {
      this.loginLoading.set(false);
    }
  }

  logout(options: { keepDraft?: boolean } = {}): void {
    // No sandbox, sair significa deixar a demonstração e voltar ao site.
    if (isSandboxActive()) {
      requestSandboxExit();
      return;
    }
    // Diferente do token de aparelho antigo, uma passkey de verdade não é
    // revogada no logout — é assim que navegadores/gerenciadores de senha
    // se comportam (sair do site não apaga o Face ID salvo). Para remover
    // o cadastro deste aparelho, ver forgetBiometricEnrollment().
    if (!options.keepDraft) this.discardDraft();
    this.screen.set('login');
    this.authPhase.set('idle');
    this.endSession();
    this.authToken.setToken(null);
    this.loginEmail.set('');
    this.loginPassword.set('');
    this.loginError.set(null);
    this.biometricAuthError.set(null);
    this.authMethod.set(this.biometricEnrollment() ? 'biometria' : 'senha');
    // Sem isto, um aparelho compartilhado (portaria, tablet de chão de
    // fábrica) continuaria mostrando os dados do tenant anterior — em
    // memória, não somem sozinhos só porque o token sumiu.
    this.resetTenantData();
  }

  private startSession(result: LoginResult): void {
    this.session.set(result);
    persistSession(result);
    this.refreshDraft();
  }

  private endSession(): void {
    this.session.set(null);
    persistSession(null);
    this.draft.set(null);
  }

  private resetTenantData(): void {
    this.pets.set([]);
    this.teamMembers.set([]);
    this.companyLocations.set([]);
    this.emergencyContacts.set([]);
    this.detailPetSignatures.set([]);
    this.customChecklistItems.set([]);
    this.companies.set([]);
    this.workTeams.set([]);
    this.emitterStatus.set(null);
  }

  selectHomeTab(tab: HomeTab): void {
    this.homeTab.set(tab);
  }

  // Trilha de auditoria da PET aberta no detalhe — quem assinou, quando,
  // por qual método. Recarregada a cada abertura (inclusive depois de
  // encerrar, pra mostrar a assinatura de encerramento que acabou de
  // entrar) e limpa ao sair, pra não vazar a lista de uma PET pra outra.
  readonly detailPetSignatures = signal<WorkPermitSignature[]>([]);

  openPetDetail(id: string): void {
    this.detailPetId.set(id);
    this.screen.set('detalhe');
    this.detailPetSignatures.set([]);
    firstValueFrom(this.workPermitsApi.findSignatures(id))
      .then((signatures) => this.detailPetSignatures.set(signatures))
      .catch(() => {
        // sem sessão real ou servidor fora do ar — a tela de detalhe
        // simplesmente não mostra a trilha de auditoria nesse caso
      });
  }

  goHome(): void {
    this.refreshDraft();
    this.screen.set('home');
  }

  // ── Assinatura eletrônica (encerramento) ──────────────────────────
  // Mesmo raciocínio do openingTimestamp da abertura: `end`/`durationMinutes`
  // precisam ficar fixos entre a assinatura e a chamada de fechamento em
  // si, senão o hash assinado não bate mais com "agora" na hora de fechar.
  readonly closingTimestamp = signal<{ end: string; durationMinutes: number } | null>(null);

  ensureClosingTimestamp(): void {
    if (this.closingTimestamp()) return;
    const id = this.detailPetId();
    const pet = this.pets().find((p) => p.id === id);
    const end = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const durationMinutes = pet ? minutesSince(pet.start) : 0;
    this.closingTimestamp.set({ end, durationMinutes });
  }

  resetClosingTimestamp(): void {
    this.closingTimestamp.set(null);
  }

  readonly closingPet = signal(false);
  readonly closingPetError = signal<string | null>(null);

  // Sem fallback local se a API falhar — mesmo raciocínio de finishPet():
  // sem uma assinatura real por trás, "fechada" na tela seria mentira. Erro
  // fica visível (closingPetError) e o técnico tenta de novo; a assinatura
  // já coletada continua válida (mesmo end/durationMinutes).
  // Alarme em aberto na hora de encerrar; `null` quando não há nenhum.
  readonly closingAlarm = signal<OpenAlarm | null>(null);

  async loadClosingAlarm(): Promise<void> {
    const id = this.detailPetId();
    if (!id) return;
    try {
      const alarm = await firstValueFrom(this.workPermitsApi.openAlarm(id));
      if (this.detailPetId() !== id) return;
      this.closingAlarm.set(alarm.since || alarm.generalSince ? alarm : null);
    } catch {
      // sem resposta, não há aviso na tela; o servidor ainda recusa encerrar
      // com alarme aberto e sem confirmação
    }
  }

  async encerrarPet(reason: string, signatureIds: string[], alarmAcknowledged = false): Promise<void> {
    const id = this.detailPetId();
    const timestamp = this.closingTimestamp();
    if (!id || !timestamp) return;

    this.closingPet.set(true);
    this.closingPetError.set(null);
    try {
      const closed = await firstValueFrom(
        this.workPermitsApi.close(id, {
          end: timestamp.end,
          durationMinutes: timestamp.durationMinutes,
          reason,
          signatureIds,
          alarmAcknowledged,
        }),
      );
      this.pets.update((list) => list.map((p) => (p.id === id ? closed : p)));
      this.resetClosingTimestamp();
      this.goHome();
    } catch (err) {
      // O alarme pode ter sido acionado com o diálogo já aberto.
      if ((err as { status?: number })?.status === 409 && !alarmAcknowledged) await this.loadClosingAlarm();
      this.closingPetError.set(
        this.closingAlarm() && !alarmAcknowledged
          ? 'Há um alarme em aberto. Leia o aviso e confirme para encerrar.'
          : closingPetErrorMessage(err),
      );
    } finally {
      this.closingPet.set(false);
    }
  }

  readonly measurementError = signal<string | null>(null);

  openMeasurementDialog(): void {
    this.measurementError.set(null);
    this.measurementGasInputs.set({ o2: '', co: '', h2s: '', lel: '' });
    this.measurementO2Cause.set('');
    this.measurementDialogOpen.set(true);
  }

  closeMeasurementDialog(): void {
    this.measurementDialogOpen.set(false);
  }

  setMeasurementGasInput(key: GasKey, value: string): void {
    this.measurementGasInputs.update((inputs) => ({ ...inputs, [key]: value }));
  }

  async confirmMeasurement(): Promise<void> {
    if (!this.measurementReady()) return;
    const id = this.detailPetId();
    if (!id) return;
    const inputs = this.measurementGasInputs();
    const gas: GasReading = {
      o2: Number(inputs.o2),
      co: Number(inputs.co),
      h2s: Number(inputs.h2s),
      lel: Number(inputs.lel),
    };
    try {
      const updated = await firstValueFrom(
        this.workPermitsApi.addReading(id, gas, this.measurementO2CauseNeeded() ? this.measurementO2Cause().trim() : undefined),
      );
      this.pets.update((list) => list.map((p) => (p.id === id ? updated : p)));
    } catch (err) {
      const status = (err as { status?: number })?.status ?? 0;
      if (status >= 400 && status < 500) {
        const message = (err as { error?: { message?: unknown } })?.error?.message;
        this.measurementError.set(typeof message === 'string' ? message : 'A medição não foi aceita.');
        return;
      }
      const time = new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const text = `O₂ ${gas.o2.toFixed(1)}% · CO ${gas.co.toFixed(0)} ppm · H₂S ${gas.h2s.toFixed(1)} ppm · LEL ${gas.lel.toFixed(0)}%`;
      const violations = this.findGasViolations(gas, time);
      this.pets.update((list) =>
        list.map((p) =>
          p.id === id
            ? {
                ...p,
                gas,
                readings: [...(p.readings ?? []), { time, text }],
                atmosphereAlerts: [
                  ...violations,
                  ...(p.atmosphereAlerts ?? []),
                ],
                alarm: violations.length > 0,
              }
            : p,
        ),
      );
    }
    this.measurementDialogOpen.set(false);
  }

  private findGasViolations(
    gas: GasReading,
    timestamp: string,
  ): AtmosphereAlert[] {
    const keys: GasKey[] = ['o2', 'co', 'h2s', 'lel'];
    return keys.flatMap((key) => {
      const message = gasViolationMessage(key, gas[key]);
      if (!message) return [];
      return [
        {
          gas: key,
          value: gas[key],
          limitText: GAS_LIMITS[key].limitText,
          message,
          timestamp,
        },
      ];
    });
  }

  // ── Wizard ────────────────────────────────────────────────────────
  // ── Rascunho ──────────────────────────────────────────────────────
  readonly draft = signal<PetDraft | null>(null);

  private refreshDraft(): void {
    const userId = this.session()?.user.id;
    this.draft.set(userId ? loadDraft(userId) : null);
  }

  /** Chamado pelo assistente a cada mudança do que o rascunho guarda. */
  autosaveDraft(): void {
    const userId = this.session()?.user.id;
    if (!userId || this.screen() !== 'nova') return;
    const registrations = (team: Badge[]) => team.map((b) => b.registration);
    const draft: PetDraft = {
      savedAt: Date.now(),
      step: this.currentStep() ?? 'metodo',
      areas: this.selectedAreas(),
      fields: { ...this.fields() },
      team: {
        equipe: registrations(this.authorizedTeam()),
        vigia: registrations(this.vigiaTeam()),
        resgate: registrations(this.resgateTeam()),
      },
    };
    // Assistente recém-aberto e vazio não apaga o rascunho anterior.
    if (draft.areas.length === 0 && !draft.fields.local && !draft.fields.descricao) return;
    saveDraft(userId, draft);
    this.draft.set(draft);
  }

  discardDraft(): void {
    const userId = this.session()?.user.id;
    if (userId) removeDraft(userId);
    this.draft.set(null);
  }

  /**
   * Retoma o rascunho com o cadastro atual. Volta no máximo até a medição do ar
   * (ou o checklist): o que depende do momento é feito de novo.
   */
  async resumeDraft(): Promise<void> {
    const draft = this.draft();
    if (!draft) return;
    await this.refreshEmissionData();
    this.startNewPet({ refresh: false });
    this.selectedAreas.set([...draft.areas]);
    this.fields.set({ ...draft.fields });
    const badges = (registrations: string[]) =>
      registrations.flatMap((registration) => {
        const member = this.teamMembers().find((m) => m.registration === registration);
        return member ? [teamMemberToBadge(member)] : [];
      });
    this.authorizedTeam.set(badges(draft.team.equipe));
    this.vigiaTeam.set(badges(draft.team.vigia));
    this.resgateTeam.set(badges(draft.team.resgate));
    const steps = this.steps();
    const limit = steps.indexOf('riscos');
    this.stepIndex.set(Math.max(0, Math.min(steps.indexOf(draft.step), limit)));
  }

  startNewPet(options: { refresh?: boolean } = {}): void {
    this.selectedAreas.set([]);
    this.stepIndex.set(0);
    this.fields.set({ ...EMPTY_FIELDS });
    this.checklistState.set({});
    this.gasInputs.set({ o2: '', co: '', h2s: '', lel: '' });
    this.ventilationOn.set(false);
    this.gasReadingsLog.set([]);
    this.currentBadge.set(null);
    this.employeeSearchQuery.set('');
    this.addingRole.set(null);
    this.authorizedTeam.set([]);
    this.vigiaTeam.set([]);
    this.resgateTeam.set([]);
    this.fireWatchRounds.set(emptyFireWatchRounds());
    this.technicianSigned.set(false);
    this.executorSigned.set(false);
    this.watchSigned.set(false);
    this.watchRegistrationOverride.set(null);
    this.hazardMarks.set({});
    this.o2Cause.set('');
    this.criticalAlerts.set([]);
    this.sitePhoto.set(null);
    this.photoUploadState.set(null);
    this.draftId.set(crypto.randomUUID());
    this.emitenteCoordinates.set(null);
    this.openingTimestamp.set(null);
    this.executorRegistrationOverride.set(null);
    this.finishPetError.set(null);
    this.guidedPage.set(0);
    this.screen.set('nova');
    if (options.refresh !== false) void this.refreshEmissionData();
  }

  // Documentos e itens de checklist mudam durante o turno; o servidor confere
  // com os atuais, então a tela busca de novo ao abrir o assistente.
  private async refreshEmissionData(): Promise<void> {
    if (!this.session()) return;
    try {
      const members = await firstValueFrom(this.teamMembersApi.findAll());
      if (members.length > 0) this.teamMembers.set(members);
      this.customChecklistItems.set(await firstValueFrom(this.checklistItemsApi.findAll()));
    } catch {
      // fica com o que já está carregado
    }
    try {
      this.emitterStatus.set(await firstValueFrom(this.workPermitsApi.emitterStatus()));
    } catch {
      this.emitterStatus.set(null);
    }
  }

  editArea(): void {
    const target = this.steps().indexOf('area');
    this.stepIndex.set(target === -1 ? 0 : target);
  }

  toggleArea(id: RiskAreaId): void {
    this.selectedAreas.update((ids) =>
      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
    );
  }

  /**
   * Escolher um local já cadastrado pré-preenche a área de risco (a do
   * cadastro do local, substituindo o que já estava marcado) e o nome/
   * unidade na etapa seguinte — continuam editáveis à mão depois, isto só
   * dá o ponto de partida. Ver CompanyLocation.
   */
  selectCompanyLocation(location: CompanyLocation): void {
    this.selectedAreas.set([...location.riskAreas]);
    this.setField('local', location.name);
    this.setField('unidade', location.unit);
  }

  // Primeira etapa do assistente: "cadastrar por NR" segue pro checklist
  // manual de área de risco de sempre — sem nada pré-marcado.
  chooseManualArea(): void {
    this.stepIndex.update((i) => i + 1);
  }

  /**
   * "Cadastrar por lugar de risco": pré-preenche via selectCompanyLocation()
   * e pula direto pra etapa de atividade — a área já foi decidida pelo local
   * escolhido, reapresentar o checklist manual seria redundante. O resumo da
   * etapa seguinte mostra a área escolhida com um link "Editar" pra quem
   * quiser ajustar à mão mesmo assim.
   */
  startFromCompanyLocation(location: CompanyLocation): void {
    this.selectCompanyLocation(location);
    const target = this.steps().indexOf('atividade');
    this.stepIndex.set(target === -1 ? this.stepIndex() + 1 : target);
  }

  setField<K extends keyof WizardFields>(name: K, value: string): void {
    this.fields.update((f) => ({ ...f, [name]: value }));
  }

  setChecklistAnswer(key: string, answer: ChecklistAnswer): void {
    if (answer === 'na' && !NOT_APPLICABLE_KEYS.has(key)) return;
    this.checklistState.update((state) => ({ ...state, [key]: answer }));
  }

  checklistAnswer(key: string): ChecklistAnswer | undefined {
    return this.checklistState()[key];
  }

  updateFireWatchRound(index: number, patch: Partial<FireWatchRound>): void {
    this.fireWatchRounds.update((rounds) =>
      rounds.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    );
  }

  // ── Gases (leitura manual) ──────────────────────────────────────────
  setGasInput(key: GasKey, value: string): void {
    this.gasInputs.update((inputs) => ({ ...inputs, [key]: value }));
  }

  toggleVentilation(): void {
    const turningOn = !this.ventilationOn();
    this.ventilationOn.set(turningOn);
    const time = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    this.gasReadingsLog.update((log) => [
      {
        time,
        text: turningOn
          ? 'Ventilação forçada ligada'
          : 'Ventilação forçada desligada',
      },
      ...log,
    ]);
  }

  /** Anota no histórico da tela a leitura com que a etapa foi concluída. */
  private registerReading(): void {
    const gas = this.liveGas();
    const time = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const text = `O₂ ${gas.o2.toFixed(1)}% · CO ${gas.co.toFixed(0)} ppm · H₂S ${gas.h2s.toFixed(1)} ppm · LEL ${gas.lel.toFixed(0)}%`;
    this.gasReadingsLog.update((log) => [{ time, text }, ...log]);
  }

  atmosphereOutOfRange(): boolean {
    const gas = this.liveGas();
    return (
      gas.o2 < 19.5 || gas.o2 > 23 || gas.co > 25 || gas.h2s > 8 || gas.lel > 10
    );
  }

  // ── Crachá ────────────────────────────────────────────────────────
  setEmployeeSearchQuery(value: string): void {
    this.employeeSearchQuery.set(value);
  }

  selectEmployeeFromSearch(member: TeamMember): void {
    this.currentBadge.set(teamMemberToBadge(member));
    this.employeeSearchQuery.set('');
  }

  teamForRole(role: PetTeamRole): Badge[] {
    if (role === 'equipe') return this.authorizedTeam();
    if (role === 'vigia') return this.vigiaTeam();
    return this.resgateTeam();
  }

  private targetForRole(role: PetTeamRole): WritableSignal<Badge[]> {
    if (role === 'equipe') return this.authorizedTeam;
    if (role === 'vigia') return this.vigiaTeam;
    return this.resgateTeam;
  }

  toggleAddPanel(role: PetTeamRole): void {
    this.addingRole.set(this.addingRole() === role ? null : role);
    this.currentBadge.set(null);
    this.employeeSearchQuery.set('');
  }

  confirmAddCurrentBadge(): void {
    const role = this.addingRole();
    const badge = this.currentBadge();
    if (!role || !badge || this.badgeBlockReasons(badge, role).length > 0) return;
    const target = this.targetForRole(role);
    if (!target().some((b) => b.registration === badge.registration)) {
      target.update((list) => [...list, badge]);
    }
    this.currentBadge.set(null);
    this.addingRole.set(null);
  }

  removeTeamMember(role: PetTeamRole, registration: string): void {
    this.targetForRole(role).update((list) => list.filter((b) => b.registration !== registration));
  }

  // ASO ou treinamento das áreas desta PET que faltam ou venceram.
  memberProblems(registration: string): string[] {
    const member = this.teamMembers().find((m) => m.registration === registration);
    return member ? documentProblems(member.documents, this.selectedAreas()) : ['cadastro não encontrado'];
  }

  // Por que esta pessoa não pode entrar nesta função; vazio libera.
  badgeBlockReasons(badge: Badge, role: PetTeamRole): string[] {
    const reasons = this.memberProblems(badge.registration);
    const others = (['equipe', 'vigia', 'resgate'] as PetTeamRole[]).filter(
      (r) => r !== role && this.teamForRole(r).some((b) => b.registration === badge.registration),
    );
    if (others.length > 0 && (role === 'vigia' || others.includes('vigia'))) {
      reasons.push('o vigia não pode ter outra função na mesma PET');
    }
    return reasons;
  }

  // O que impede a equipe atual (as áreas podem ter mudado depois de montada).
  teamProblem(): string | null {
    const areas = this.selectedAreas();
    const team: PetTeamMember[] = [
      ...this.badgesToTeam(this.authorizedTeam(), 'equipe'),
      ...this.badgesToTeam(this.vigiaTeam(), 'vigia'),
      ...this.badgesToTeam(this.resgateTeam(), 'resgate'),
    ];
    const composition = teamCompositionProblem(areas, team);
    if (composition) return composition;
    const blocked = team.find((m) => this.memberProblems(m.registration).length > 0);
    return blocked
      ? `${blocked.name} não pode entrar: ${this.memberProblems(blocked.registration).join(', ')}. Retire da equipe.`
      : null;
  }

  validityProblem(): string | null {
    return computeValidUntil(this.fields().fim)
      ? null
      : 'O término previsto precisa ser um horário nas próximas 12 horas.';
  }

  // Relógio para a validade: sem ele a lista não passaria a "VENCIDA" sozinha.
  readonly clock = signal(Date.now());

  isPetExpired(pet: Pet): boolean {
    return isExpired(pet, this.clock());
  }

  // ── Assinaturas ──────────────────────────────────────────────────
  setTechnicianSigned(v: boolean): void {
    this.technicianSigned.set(v);
  }
  setExecutorSigned(v: boolean): void {
    this.executorSigned.set(v);
  }

  // ── Navegação do wizard ──────────────────────────────────────────
  canAdvance(): boolean {
    // Sem "Avançar" genérico na primeira etapa: os dois botões dela decidem o
    // próximo passo sozinhos (ver chooseManualArea/startFromCompanyLocation).
    return this.currentStep() !== 'metodo' && this.advanceProblem() === null;
  }

  /** O que falta na etapa atual e onde está na tela; null libera o avanço. */
  advanceProblem(): AdvanceProblem | null {
    const step = this.currentStep();
    const problem = (text: string, target: string): AdvanceProblem => ({ text, target });
    if (step === 'area') {
      return this.selectedAreas().length > 0 ? null : problem('Marque pelo menos um perigo.', '.area-option');
    }
    // Uma PET sem descrição do serviço, local ou unidade não identifica o
    // trabalho autorizado — o resto (horários) segue opcional.
    if (step === 'atividade') {
      const f = this.fields();
      if (!f.descricao.trim()) return problem('Escreva o que vai ser feito.', '[data-field="descricao"]');
      if (!f.unidade.trim()) return problem('Escolha a unidade.', '[data-field="unidade"]');
      if (!f.local.trim()) return problem('Informe o lugar do serviço.', '[data-field="local"]');
      const validity = this.validityProblem();
      return validity ? problem(validity, '[data-field="fim"]') : null;
    }
    if (step === 'riscos') {
      for (const area of this.selectedAreas()) {
        const text = areaHazardProblem(area, this.hazardMarks());
        if (text) return problem(text, `[data-hazards="${area}"]`);
      }
      return null;
    }
    if (step === 'gases') {
      const inputs = this.gasInputs();
      const keys: GasKey[] = ['o2', 'co', 'h2s', 'lel'];
      const empty = keys.filter((k) => inputs[k].trim() === '' || Number.isNaN(Number(inputs[k])));
      if (empty.length > 0) {
        return problem(`Falta medir: ${empty.map((k) => GAS_LIMITS[k].plain).join(', ')}.`, `[data-gas="${empty[0]}"]`);
      }
      const bad = keys.find((k) => !isGasWithinLimit(k, Number(inputs[k])));
      if (bad) return problem('O ar está perigoso. Não é possível avançar.', `[data-gas="${bad}"]`);
      return this.o2CauseProblem();
    }
    if (step === 'qr') {
      const areas = this.selectedAreas();
      if (this.authorizedTeam().length === 0) return problem('Adicione quem vai executar o serviço.', '[data-role="equipe"]');
      if (areas.includes('confinado') && this.vigiaTeam().length === 0) {
        return problem('Falta quem fica fora vigiando (NR-33 exige).', '[data-role="vigia"]');
      }
      const team = this.teamProblem();
      if (team) return problem(team, '[data-blocked]');
      if (this.authorizedTeam().every((b) => this.cannotSign(b.registration))) {
        return problem('Ninguém da equipe consegue assinar: falta PIN ou telefone. Peça ao gestor.', '[data-role="equipe"]');
      }
      return this.needsWatchSignature() && this.vigiaTeam().every((b) => this.cannotSign(b.registration))
        ? problem('O vigia não consegue assinar: falta PIN ou telefone. Peça ao gestor.', '[data-role="vigia"]')
        : null;
    }
    if (step === 'check') {
      const unanswered = this.checklistUnansweredCount();
      if (unanswered > 0) {
        return problem(
          unanswered === 1 ? 'Falta responder 1 pergunta.' : `Faltam responder ${unanswered} perguntas.`,
          '[data-pending]',
        );
      }
      return this.checklistBlocked()
        ? problem('Há resposta NÃO. Resolva antes de avançar.', '.check-item--nao')
        : null;
    }
    if (step === 'sig') {
      const emitter = this.emitterProblem();
      if (emitter) return problem(emitter, '[data-emitter]');
      if (!this.technicianSigned()) return problem('Falta a assinatura de quem libera.', '[data-sig="emitente"]');
      if (!this.executorSigned()) {
        return problem('Falta a assinatura de quem responde pelo serviço.', '[data-sig="executante"]');
      }
      if (this.needsWatchSignature() && !this.watchSigned()) {
        return problem('Falta a assinatura de quem fica fora vigiando.', '[data-sig="vigia"]');
      }
    }
    return null;
  }

  /** Sem PIN nem telefone no cadastro não há como assinar como executante. */
  cannotSign(registration: string): boolean {
    return this.teamMembers().find((m) => m.registration === registration)?.canSign === false;
  }

  // ── Modo guiado ───────────────────────────────────────────────────
  readonly guidedPageList = computed(() =>
    guidedPages(this.currentStep(), this.checklistGroups(), this.selectedAreas()),
  );
  readonly currentGuidedPage = computed<GuidedPage | undefined>(() => {
    const pages = this.guidedPageList();
    return pages[Math.min(this.guidedPage(), pages.length - 1)];
  });
  private readonly onLastGuidedPage = computed(() => this.guidedPage() >= this.guidedPageList().length - 1);

  /**
   * O que falta na tela guiada. Na última tela da etapa vale a trava da etapa
   * inteira (a mesma do assistente comum), então nenhuma regra fica de fora.
   */
  guidedProblem(): AdvanceProblem | null {
    const page = this.currentGuidedPage();
    if (!page) return null;
    const problem = (text: string, target: string): AdvanceProblem => ({ text, target });
    switch (page.kind) {
      case 'onde': {
        const f = this.fields();
        if (!f.local.trim()) return problem('Escolha o lugar do serviço.', '[data-field="local"]');
        return f.unidade.trim() ? null : problem('Escolha a unidade.', '[data-field="unidade"]');
      }
      case 'servico':
        return this.fields().descricao.trim() ? null : problem('Toque no que vai ser feito.', '.guided-card');
      case 'cuidados': {
        const text = areaHazardProblem(page.areaId, this.hazardMarks());
        if (text) return problem(text, `[data-hazards="${page.areaId}"]`);
        break;
      }
      case 'ar': {
        const raw = this.gasInputs()[page.gas];
        if (raw.trim() === '' || Number.isNaN(Number(raw))) {
          return problem('Digite o número do medidor.', `[data-gas="${page.gas}"]`);
        }
        if (!isGasWithinLimit(page.gas, Number(raw))) {
          return problem('O ar está perigoso. Não é possível avançar.', `[data-gas="${page.gas}"]`);
        }
        if (page.gas === 'o2' && this.o2CauseProblem()) return this.o2CauseProblem();
        break;
      }
      case 'equipe': {
        const blocked = this.teamForRole(page.role).find((b) => this.memberProblems(b.registration).length > 0);
        if (blocked) return problem(`${blocked.name} não pode entrar. Retire da equipe.`, '[data-blocked]');
        if (page.role === 'equipe' && this.authorizedTeam().length === 0) {
          return problem('Adicione quem vai executar o serviço.', '[data-role="equipe"]');
        }
        if (page.role === 'vigia' && this.selectedAreas().includes('confinado') && this.vigiaTeam().length === 0) {
          return problem('Falta quem fica fora vigiando (NR-33 exige).', '[data-role="vigia"]');
        }
        break;
      }
      case 'pergunta': {
        const answer = this.checklistAnswer(page.key);
        if (answer === undefined) return problem('Responda para continuar.', '.guided-answers');
        return answer === 'nao' ? problem('Resposta NÃO: não comece o serviço.', '.guided-answers') : null;
      }
      case 'foto':
        return null;
      case 'assinar': {
        const emitter = this.emitterProblem();
        if (emitter) return problem(emitter, '[data-emitter]');
        if (page.signer === 'emitente' && !this.technicianSigned()) {
          return problem('Falta a assinatura de quem libera.', '[data-sig="emitente"]');
        }
        if (page.signer === 'executante' && !this.executorSigned()) {
          return problem('Falta a assinatura de quem responde pelo serviço.', '[data-sig="executante"]');
        }
        break;
      }
    }
    return this.onLastGuidedPage() ? this.advanceProblem() : null;
  }

  guidedNext(): void {
    if (this.guidedProblem()) return;
    if (!this.onLastGuidedPage()) {
      this.guidedPage.update((i) => i + 1);
      return;
    }
    const step = this.currentStep();
    if (step === 'metodo') this.chooseManualArea();
    else if (!this.canAdvance()) return;
    else this.advance();
    // Na última etapa o avanço é a emissão: a tela fica onde está.
    if (step !== 'sig') this.guidedPage.set(0);
  }

  guidedBack(): void {
    if (this.guidedPage() > 0) {
      this.guidedPage.update((i) => i - 1);
      return;
    }
    const first = this.stepIndex() === 0;
    this.back();
    if (!first) this.guidedPage.set(this.guidedPageList().length - 1);
  }

  advanceStepLabel(): string {
    const steps = this.steps();
    const isLast = this.stepIndex() === steps.length - 1;
    if (isLast && this.finishingPet()) return 'Emitindo…';
    return isLast ? 'Emitir PET' : 'Avançar';
  }

  back(): void {
    if (this.screen() !== 'nova') {
      this.goHome();
      return;
    }
    if (this.stepIndex() === 0) {
      this.goHome();
      return;
    }
    this.stepIndex.update((i) => i - 1);
  }

  advance(): void {
    if (!this.canAdvance()) return;
    const steps = this.steps();
    const isLast = this.stepIndex() === steps.length - 1;
    if (isLast) {
      this.finishPet();
      return;
    }
    if (this.currentStep() === 'gases') this.registerReading();
    this.stepIndex.update((i) => i + 1);
  }

  private badgesToTeam(badges: Badge[], petRole: PetTeamRole): PetTeamMember[] {
    return badges.map((b) => ({
      name: b.name,
      registration: b.registration,
      role: b.role,
      petRole,
    }));
  }

  // Sem fallback local se a API falhar (ao contrário de outros cadastros
  // deste serviço): as duas assinaturas eletrônicas só existem de verdade
  // no servidor, então fabricar uma PET local aqui criaria uma permissão
  // "emitida" sem nenhuma assinatura real por trás dela — exatamente o
  // problema que esta feature existe para resolver. Erro fica visível
  // (finishPetError) e o técnico tenta de novo; as assinaturas já
  // coletadas continuam válidas (mesmo draftId).
  private async finishPet(): Promise<void> {
    this.ensureOpeningTimestamp();
    const snapshot = this.openingContentSnapshot();
    // O tipo do computed é deliberadamente solto (Record<string, unknown> —
    // ver openingContentSnapshot()): é o mesmo objeto usado pra montar o
    // hash assinado, então o formato precisa seguir exatamente o que o
    // back-end recompõe, não a interface estrita da API.
    const payload = {
      ...snapshot,
      draftId: this.draftId(),
      coordinates: this.emitenteCoordinates() ?? undefined,
    } as unknown as CreateWorkPermitPayload;

    this.finishingPet.set(true);
    this.finishPetError.set(null);
    let pet: Pet;
    try {
      pet = await firstValueFrom(this.workPermitsApi.create(payload));
    } catch (err) {
      this.finishPetError.set(finishPetErrorMessage(err));
      if ((err as { status?: number })?.status === 409) {
        // Conteúdo mudou depois de assinado — força reassinatura com um
        // draftId novo em vez de deixar o técnico reenviar contra
        // assinaturas que o back-end já considera inválidas para este
        // conteúdo.
        this.technicianSigned.set(false);
        this.executorSigned.set(false);
        this.watchSigned.set(false);
        this.draftId.set(crypto.randomUUID());
      }
      return;
    } finally {
      this.finishingPet.set(false);
    }
    this.pets.update((list) => [pet, ...list]);
    this.emittedPetId.set(pet.id);
    this.screen.set('emitida');
    this.discardDraft();
    if (this.sitePhoto()) void this.uploadSitePhoto(pet.id);
  }

  retryPhotoUpload(): void {
    const id = this.emittedPetId();
    if (id && this.sitePhoto() && this.photoUploadState() === 'failed') void this.uploadSitePhoto(id);
  }

  private async uploadSitePhoto(petId: string): Promise<void> {
    const photo = this.sitePhoto();
    if (!photo) return;
    this.photoUploadState.set('sending');
    try {
      const updated = await firstValueFrom(this.workPermitsApi.uploadPhoto(petId, dataUrlToBlob(photo)));
      this.pets.update((list) => list.map((p) => (p.id === petId ? updated : p)));
      this.photoUploadState.set('ok');
    } catch {
      this.photoUploadState.set('failed');
    }
  }
}

function minutesSince(startHHmm: string): number {
  const [hours, minutes] = startHHmm.split(':').map(Number);
  const now = new Date();
  const start = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    hours || 0,
    minutes || 0,
  );
  return Math.max(1, Math.round((now.getTime() - start.getTime()) / 60000));
}

/**
 * Mensagem de falha de login, em português, para quem está na portaria.
 *
 * 401 vem do `LocalAuthGuard` (credencial não confere) e `status === 0` é
 * rede/servidor fora do ar — dois problemas diferentes que exigem ações
 * diferentes de quem está na tela, então não podem virar o mesmo texto.
 */
function loginErrorMessage(err: unknown): string {
  const status = (err as { status?: number })?.status;
  if (status === 401) return 'E-mail ou senha inválidos.';
  if (status === 400) return 'Informe um e-mail válido e a senha.';
  if (status === 0 || status === undefined) {
    return 'Servidor de autenticação indisponível. Verifique se o back-end está no ar.';
  }
  const body = (err as { error?: { message?: unknown } })?.error;
  if (
    body &&
    typeof body === 'object' &&
    typeof body.message === 'string' &&
    body.message.trim()
  ) {
    return body.message;
  }
  return 'Não foi possível entrar agora. Tente novamente.';
}

/**
 * Mensagem de falha de biometria nativa (WebAuthn), em português.
 *
 * `WebAuthnError` cobre falhas do próprio navegador/autenticador (usuário
 * cancelou o prompt, aparelho sem biometria configurada etc.); um status
 * HTTP vem de o servidor recusar a cerimônia (desafio expirado, credencial
 * desconhecida) — os dois merecem textos diferentes do genérico de login
 * por senha.
 */
function biometricErrorMessage(err: unknown): string {
  if (err instanceof WebAuthnError) {
    if (err.code === 'ERROR_CEREMONY_ABORTED') return 'Verificação cancelada.';
    return 'Não foi possível confirmar a biometria neste aparelho.';
  }
  const status = (err as { status?: number })?.status;
  if (status === 401) return 'Biometria não reconhecida. Entre por e-mail e senha.';
  if (status === 0) return 'Servidor de autenticação indisponível.';
  return 'Não foi possível confirmar a biometria neste aparelho.';
}

/**
 * Por que a PET não foi emitida, na linguagem de quem está em campo.
 *
 * 409 é o back-end recusando porque o conteúdo mudou depois de assinado
 * (ver WorkPermitSignaturesService.requireDraftSignatures) — as duas
 * assinaturas já coletadas ficam inválidas para este conteúdo, por isso
 * finishPet() já zera technicianSigned/executorSigned e gera um draftId
 * novo antes de mostrar esta mensagem.
 */
function finishPetErrorMessage(err: unknown): string {
  const status = (err as { status?: number })?.status;
  if (status === 409) {
    return 'O conteúdo da PET mudou depois de assinado — assine de novo e emita outra vez.';
  }
  if (status === 400) {
    const body = (err as { error?: { message?: unknown } })?.error;
    if (typeof body?.message === 'string' && body.message.trim()) return body.message;
    return 'Faltou concluir alguma assinatura antes de emitir a PET.';
  }
  if (status === 0 || status === undefined || status >= 502) {
    return 'Servidor indisponível: a PET não foi emitida. As assinaturas já coletadas continuam válidas — tente de novo quando a conexão voltar.';
  }
  if (status === 401) {
    return 'Sua sessão expirou. Entre de novo com e-mail e senha para continuar.';
  }
  return 'Não foi possível emitir a PET agora. Tente novamente.';
}

/** Mesmo raciocínio de finishPetErrorMessage(), para o encerramento. */
function closingPetErrorMessage(err: unknown): string {
  const status = (err as { status?: number })?.status;
  if (status === 409) {
    return 'O conteúdo do encerramento mudou depois de assinado — assine de novo.';
  }
  if (status === 400) {
    const body = (err as { error?: { message?: unknown } })?.error;
    if (typeof body?.message === 'string' && body.message.trim()) return body.message;
    return 'Assine o encerramento antes de confirmar.';
  }
  if (status === 0 || status === undefined || status >= 502) {
    return 'Servidor indisponível: a PET não foi encerrada. A assinatura já coletada continua válida — tente de novo quando a conexão voltar.';
  }
  if (status === 401) {
    return 'Sua sessão expirou. Entre de novo com e-mail e senha para continuar.';
  }
  return 'Não foi possível encerrar a PET agora. Tente novamente.';
}
