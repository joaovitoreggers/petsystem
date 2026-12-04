import { of, throwError } from 'rxjs';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser';
import { PetStateService } from './pet-state.service';
import { LoginResult } from './services/auth-api.service';
import { BiometricEnrollment } from './services/device-auth.service';

// Mock explícito (com uma classe de verdade para WebAuthnError, não só
// jest.fn()): PetStateService faz `instanceof WebAuthnError` para distinguir
// "usuário cancelou o prompt" de outras falhas — um mock genérico quebraria
// esse `instanceof`, já que a classe real nunca é executada em teste (o
// browser real é quem mostra o prompt nativo).
jest.mock('@simplewebauthn/browser', () => ({
  startAuthentication: jest.fn(),
  startRegistration: jest.fn(),
  WebAuthnError: class WebAuthnError extends Error {
    code: string;
    constructor(opts: { message: string; code: string }) {
      super(opts.message);
      this.code = opts.code;
      this.name = 'WebAuthnError';
    }
  },
}));

const mockStartAuthentication = startAuthentication as jest.Mock;
const mockStartRegistration = startRegistration as jest.Mock;

function authenticatedUser(overrides: Partial<LoginResult['user']>): LoginResult['user'] {
  return {
    id: 'u1',
    name: 'Test User',
    email: 'user@petsystem.local',
    role: 'tecnico',
    companyGroupId: null,
    branchId: null,
    companyGroupName: null,
    branchName: null,
    ...overrides,
  };
}

function enrollment(overrides: Partial<BiometricEnrollment> = {}): BiometricEnrollment {
  return {
    credentialId: 'cred-1',
    userLabel: 'user@petsystem.local',
    ...overrides,
  };
}

// PetStateService é instanciado direto (sem TestBed): o construtor só
// injeta serviços via parâmetros normais e não chama `effect()`/`inject()`,
// então dublês simples bastam — mesmo padrão de teste unitário usado no
// back-end (`new Service(mockDep)`), sem a máquina pesada do Angular DI.
function createState(
  loginResult: LoginResult,
  options: { existingEnrollment?: BiometricEnrollment | null } = {},
) {
  const workPermitsApi = {
    findAll: jest.fn(() => throwError(() => new Error('unauthenticated'))),
    uploadPhoto: jest.fn(() => throwError(() => new Error('offline'))),
  };
  const teamMembersApi = { findAll: jest.fn(() => throwError(() => new Error('unauthenticated'))) };
  const companyLocationsApi = { findAll: jest.fn(() => throwError(() => new Error('unauthenticated'))) };
  const emergencyContactsApi = { findAll: jest.fn(() => throwError(() => new Error('unauthenticated'))) };
  const evacuationApi = {
    trigger: jest.fn(() => throwError(() => new Error('unauthenticated'))),
    resolve: jest.fn(() => throwError(() => new Error('unauthenticated'))),
  };
  const checklistItemsApi = { findAll: jest.fn(() => throwError(() => new Error('unauthenticated'))) };
  const authApi = {
    login: jest.fn(() => of(loginResult)),
    getBiometricRegistrationOptions: jest.fn(() =>
      of({} as PublicKeyCredentialCreationOptionsJSON),
    ),
    verifyBiometricRegistration: jest.fn(() => of(undefined)),
    getBiometricLoginOptions: jest.fn(() =>
      of({
        options: {} as PublicKeyCredentialRequestOptionsJSON,
        challengeId: 'challenge-1',
      }),
    ),
    verifyBiometricLogin: jest.fn(() => of(loginResult)),
    forgetBiometricCredential: jest.fn(() => of(undefined)),
  };
  const authToken = { setToken: jest.fn(), getToken: jest.fn(), onUnauthorized: jest.fn() };
  const deviceAuth = {
    get: jest.fn(() => options.existingEnrollment ?? null),
    save: jest.fn(),
    clear: jest.fn(),
  };

  const state = new PetStateService(
    workPermitsApi as never,
    teamMembersApi as never,
    companyLocationsApi as never,
    emergencyContactsApi as never,
    evacuationApi as never,
    checklistItemsApi as never,
    { findAll: jest.fn(() => of([])) } as never,
    { findAll: jest.fn(() => of([])) } as never,
    authApi as never,
    authToken as never,
    deviceAuth as never,
  );
  return { state, authApi, authToken, deviceAuth, workPermitsApi };
}

describe('PetStateService — multi-tenancy session gating', () => {
  it('canManageTeam and isPlatformAdmin are both false before any login', () => {
    const { state } = createState({
      accessToken: 't',
      user: authenticatedUser({ role: 'tecnico' }),
    });

    expect(state.canManageTeam()).toBe(false);
    expect(state.isPlatformAdmin()).toBe(false);
  });

  it.each(['admin', 'gestor', 'platform-admin'])(
    'canManageTeam is true for a %s session',
    async (role) => {
      const { state } = createState({
        accessToken: 't',
        user: authenticatedUser({ role }),
      });
      state.setLoginEmail(`${role}@petsystem.local`);
      state.setLoginPassword('senha123');

      await state.loginWithPassword();

      expect(state.canManageTeam()).toBe(true);
    },
  );

  it('canManageTeam is false for a plain tecnico session', async () => {
    const { state } = createState({
      accessToken: 't',
      user: authenticatedUser({ role: 'tecnico' }),
    });
    state.setLoginEmail('tecnico@petsystem.local');
    state.setLoginPassword('senha123');

    await state.loginWithPassword();

    expect(state.canManageTeam()).toBe(false);
    expect(state.isPlatformAdmin()).toBe(false);
  });

  it('isPlatformAdmin is true only for a platform-admin session', async () => {
    const { state } = createState({
      accessToken: 't',
      user: authenticatedUser({ role: 'platform-admin', companyGroupId: null }),
    });
    state.setLoginEmail('platform-admin@petsystem.local');
    state.setLoginPassword('senha123');

    await state.loginWithPassword();

    expect(state.isPlatformAdmin()).toBe(true);
    expect(state.canManageTeam()).toBe(true);
  });

  it('isPlatformAdmin is false for an admin session (has a company group)', async () => {
    const { state } = createState({
      accessToken: 't',
      user: authenticatedUser({ role: 'admin', companyGroupId: 'group-1' }),
    });
    state.setLoginEmail('admin@petsystem.local');
    state.setLoginPassword('senha123');

    await state.loginWithPassword();

    expect(state.isPlatformAdmin()).toBe(false);
    expect(state.canManageTeam()).toBe(true);
  });

  it('volta ao login quando a API recusa o token da sessão (expirado)', async () => {
    const { state, authToken } = createState({
      accessToken: 'the-jwt',
      user: { id: 'u1', email: 'a@b.c', role: 'gestor', companyGroupId: 'g1', branchId: null, name: 'A', companyGroupName: 'G', branchName: null },
    });
    state.setLoginEmail('a@b.c');
    state.setLoginPassword('x');
    await state.loginWithPassword();
    expect(state.session()).not.toBeNull();

    const handler = authToken.onUnauthorized.mock.calls[0][0] as () => void;
    handler();

    expect(state.session()).toBeNull();
    expect(state.screen()).toBe('login');
  });

  it('stores the JWT in AuthTokenService on login and clears it on logout', async () => {
    const { state, authToken } = createState({
      accessToken: 'the-jwt',
      user: authenticatedUser({ role: 'gestor', companyGroupId: 'group-1' }),
    });
    state.setLoginEmail('gestor@petsystem.local');
    state.setLoginPassword('senha123');

    await state.loginWithPassword();
    expect(authToken.setToken).toHaveBeenCalledWith('the-jwt');

    state.logout();
    expect(authToken.setToken).toHaveBeenCalledWith(null);
    expect(state.canManageTeam()).toBe(false);
    expect(state.isPlatformAdmin()).toBe(false);
  });

  describe('tenantLabel', () => {
    it('is null before any login', () => {
      const { state } = createState({ accessToken: 't', user: authenticatedUser({}) });
      expect(state.tenantLabel()).toBeNull();
    });

    it('is just the group name for a group-wide session (no branch)', async () => {
      const { state } = createState({
        accessToken: 't',
        user: authenticatedUser({
          role: 'gestor',
          companyGroupId: 'group-1',
          companyGroupName: 'Cooperativa Agroindustrial Exemplo',
          branchName: null,
        }),
      });
      state.setLoginEmail('gestor@petsystem.local');
      state.setLoginPassword('senha123');

      await state.loginWithPassword();

      expect(state.tenantLabel()).toBe('Cooperativa Agroindustrial Exemplo');
    });

    it('is "group · branch" for a branch-restricted session', async () => {
      const { state } = createState({
        accessToken: 't',
        user: authenticatedUser({
          role: 'tecnico',
          companyGroupId: 'group-1',
          branchId: 'branch-1',
          companyGroupName: 'Cooperativa Agroindustrial Exemplo',
          branchName: 'Matelândia',
        }),
      });
      state.setLoginEmail('tecnico@petsystem.local');
      state.setLoginPassword('senha123');

      await state.loginWithPassword();

      expect(state.tenantLabel()).toBe('Cooperativa Agroindustrial Exemplo · Matelândia');
    });

    it('is null for platform-admin (no group of their own)', async () => {
      const { state } = createState({
        accessToken: 't',
        user: authenticatedUser({
          role: 'platform-admin',
          companyGroupId: null,
          companyGroupName: null,
        }),
      });
      state.setLoginEmail('platform-admin@petsystem.local');
      state.setLoginPassword('senha123');

      await state.loginWithPassword();

      expect(state.tenantLabel()).toBeNull();
    });

    it('goes back to null on logout', async () => {
      const { state } = createState({
        accessToken: 't',
        user: authenticatedUser({
          role: 'gestor',
          companyGroupId: 'group-1',
          companyGroupName: 'Cooperativa Agroindustrial Exemplo',
        }),
      });
      state.setLoginEmail('gestor@petsystem.local');
      state.setLoginPassword('senha123');
      await state.loginWithPassword();
      expect(state.tenantLabel()).not.toBeNull();

      state.logout();

      expect(state.tenantLabel()).toBeNull();
    });
  });
});

describe('PetStateService — biometria nativa do aparelho (facilita acesso de quem já tem conta)', () => {
  beforeEach(() => {
    mockStartAuthentication.mockReset();
    mockStartRegistration.mockReset();
  });

  it('has no biometric enrollment on a fresh device', () => {
    const { state } = createState({ accessToken: 't', user: authenticatedUser({}) });

    expect(state.hasBiometricEnrollment()).toBe(false);
    expect(state.authMethod()).toBe('senha');
  });

  it('loads an existing enrollment from this device on startup', () => {
    const existing = enrollment();
    const { state } = createState({ accessToken: 't', user: authenticatedUser({}) }, {
      existingEnrollment: existing,
    });

    expect(state.hasBiometricEnrollment()).toBe(true);
    expect(state.authMethod()).toBe('biometria');
  });

  describe('startBiometricLogin', () => {
    it('fetches login options, runs the platform ceremony, and exchanges the signed assertion for a real session', async () => {
      const loginResult: LoginResult = {
        accessToken: 'real-jwt',
        user: authenticatedUser({ role: 'tecnico' }),
      };
      const { state, authApi, authToken } = createState(loginResult);
      const optionsJSON = { challenge: 'c' } as PublicKeyCredentialRequestOptionsJSON;
      authApi.getBiometricLoginOptions.mockReturnValue(
        of({ options: optionsJSON, challengeId: 'challenge-1' }),
      );
      const response = { id: 'cred-1' } as AuthenticationResponseJSON;
      mockStartAuthentication.mockResolvedValue(response);

      await state.startBiometricLogin();

      expect(mockStartAuthentication).toHaveBeenCalledWith({ optionsJSON });
      expect(authApi.verifyBiometricLogin).toHaveBeenCalledWith('challenge-1', response);
      expect(authToken.setToken).toHaveBeenCalledWith('real-jwt');
      expect(state.session()?.accessToken).toBe('real-jwt');
      expect(state.biometricAuthError()).toBeNull();
    });

    it('shows a friendly message and stays logged out when the user cancels the platform prompt', async () => {
      const { state } = createState({ accessToken: 't', user: authenticatedUser({}) });
      mockStartAuthentication.mockRejectedValue(
        new WebAuthnError({ message: 'aborted', code: 'ERROR_CEREMONY_ABORTED', cause: new Error('aborted') }),
      );

      await state.startBiometricLogin();

      expect(state.session()).toBeNull();
      expect(state.biometricAuthError()).toBe('Verificação cancelada.');
      expect(state.authPhase()).toBe('idle');
    });

    it('shows a clear message when the server rejects the signed assertion (unknown/expired credential)', async () => {
      const { state, authApi } = createState({ accessToken: 't', user: authenticatedUser({}) });
      mockStartAuthentication.mockResolvedValue({ id: 'cred-1' } as AuthenticationResponseJSON);
      authApi.verifyBiometricLogin.mockReturnValue(
        throwError(() => Object.assign(new Error('401'), { status: 401 })),
      );

      await state.startBiometricLogin();

      expect(state.session()).toBeNull();
      expect(state.biometricAuthError()).toContain('não reconhecida');
    });
  });

  describe('enrollment after a real email/senha login', () => {
    it('offers enrollment instead of going straight home when this device has none yet', async () => {
      const { state } = createState({ accessToken: 't', user: authenticatedUser({}) });
      state.setLoginEmail('tecnico@petsystem.local');
      state.setLoginPassword('senha123');

      await state.loginWithPassword();

      expect(state.enrollPromptOpen()).toBe(true);
      expect(state.screen()).toBe('login');
    });

    it('goes straight home when a device enrollment already exists', async () => {
      const { state } = createState(
        { accessToken: 't', user: authenticatedUser({}) },
        { existingEnrollment: enrollment() },
      );
      state.setLoginEmail('tecnico@petsystem.local');
      state.setLoginPassword('senha123');

      await state.loginWithPassword();

      expect(state.enrollPromptOpen()).toBe(false);
      expect(state.screen()).toBe('home');
    });

    it('confirmBiometricEnrollment fetches registration options, runs the ceremony, verifies it server-side, and saves the credential id locally', async () => {
      const { state, authApi, deviceAuth } = createState({
        accessToken: 't',
        user: authenticatedUser({ email: 'tecnico@petsystem.local' }),
      });
      state.setLoginEmail('tecnico@petsystem.local');
      state.setLoginPassword('senha123');
      await state.loginWithPassword();
      expect(state.enrollPromptOpen()).toBe(true);

      const response = { id: 'new-cred-id' } as RegistrationResponseJSON;
      mockStartRegistration.mockResolvedValue(response);

      await state.confirmBiometricEnrollment();

      expect(authApi.getBiometricRegistrationOptions).toHaveBeenCalled();
      expect(authApi.verifyBiometricRegistration).toHaveBeenCalledWith(response);
      expect(deviceAuth.save).toHaveBeenCalledWith(
        expect.objectContaining({ credentialId: 'new-cred-id' }),
      );
      expect(state.hasBiometricEnrollment()).toBe(true);
      expect(state.enrollPromptOpen()).toBe(false);
      expect(state.screen()).toBe('home');
    });

    it('sets an error and keeps the dialog open when the platform ceremony fails', async () => {
      const { state } = createState({
        accessToken: 't',
        user: authenticatedUser({ email: 'tecnico@petsystem.local' }),
      });
      state.setLoginEmail('tecnico@petsystem.local');
      state.setLoginPassword('senha123');
      await state.loginWithPassword();
      mockStartRegistration.mockRejectedValue(
        new WebAuthnError({ message: 'aborted', code: 'ERROR_CEREMONY_ABORTED', cause: new Error('aborted') }),
      );

      await state.confirmBiometricEnrollment();

      expect(state.enrollError()).toBe('Verificação cancelada.');
      expect(state.enrollPromptOpen()).toBe(true);
      expect(state.hasBiometricEnrollment()).toBe(false);
    });

    it('skipBiometricEnrollment proceeds home without saving anything', async () => {
      const { state, deviceAuth } = createState({ accessToken: 't', user: authenticatedUser({}) });
      state.setLoginEmail('tecnico@petsystem.local');
      state.setLoginPassword('senha123');
      await state.loginWithPassword();

      state.skipBiometricEnrollment();

      expect(deviceAuth.save).not.toHaveBeenCalled();
      expect(state.hasBiometricEnrollment()).toBe(false);
      expect(state.screen()).toBe('home');
    });
  });

  describe('logout', () => {
    it('does NOT clear the local biometric enrollment — a passkey survives logout, the same way a browser-saved one does', () => {
      const { state, authApi, deviceAuth } = createState(
        { accessToken: 't', user: authenticatedUser({}) },
        { existingEnrollment: enrollment() },
      );

      state.logout();

      expect(authApi.forgetBiometricCredential).not.toHaveBeenCalled();
      expect(deviceAuth.clear).not.toHaveBeenCalled();
      expect(state.hasBiometricEnrollment()).toBe(true);
      expect(state.authMethod()).toBe('biometria');
    });

    it('falls back to the senha tab after logout when this device has no enrollment', () => {
      const { state } = createState({ accessToken: 't', user: authenticatedUser({}) });

      state.logout();

      expect(state.authMethod()).toBe('senha');
    });
  });

  describe('forgetBiometricEnrollment', () => {
    it('calls the server to forget the credential and clears it locally', async () => {
      const { state, authApi, deviceAuth } = createState(
        { accessToken: 't', user: authenticatedUser({}) },
        { existingEnrollment: enrollment({ credentialId: 'cred-1' }) },
      );

      await state.forgetBiometricEnrollment();

      expect(authApi.forgetBiometricCredential).toHaveBeenCalledWith('cred-1');
      expect(deviceAuth.clear).toHaveBeenCalled();
      expect(state.hasBiometricEnrollment()).toBe(false);
      expect(state.authMethod()).toBe('senha');
    });

    it('still clears locally even when the server call fails (offline)', async () => {
      const { state, deviceAuth, authApi } = createState(
        { accessToken: 't', user: authenticatedUser({}) },
        { existingEnrollment: enrollment() },
      );
      authApi.forgetBiometricCredential.mockReturnValue(throwError(() => new Error('offline')));

      await state.forgetBiometricEnrollment();

      expect(deviceAuth.clear).toHaveBeenCalled();
      expect(state.hasBiometricEnrollment()).toBe(false);
    });
  });
});

describe('PetStateService — etapa "Atividade e local" do assistente', () => {
  const login: LoginResult = {
    accessToken: 't',
    user: authenticatedUser({}),
  } as LoginResult;

  function onAtividade() {
    const { state } = createState(login);
    state.startNewPet();
    state.startFromCompanyLocation({
      id: 'l1',
      name: 'Silo 1',
      unit: 'Matelândia',
      riskAreas: ['confinado'],
    } as never);
    return state;
  }

  it('só libera "Avançar" com descrição, unidade e local preenchidos', () => {
    const state = onAtividade();
    expect(state.currentStep()).toBe('atividade');
    // Local e unidade vêm do cadastro do local; falta a descrição.
    expect(state.canAdvance()).toBe(false);

    state.setField('descricao', '   ');
    expect(state.canAdvance()).toBe(false);

    state.setField('descricao', 'Limpeza do silo');
    expect(state.canAdvance()).toBe(true);
  });

  it('deduz a empresa executante das empresas dos funcionários da equipe autorizada', () => {
    const state = onAtividade();
    state.teamMembers.set([
      { name: 'A', registration: '1', role: 'r', company: 'Exemplo', unit: 'u', documents: {} },
      { name: 'B', registration: '2', role: 'r', company: 'Alfa', unit: 'u', documents: {} },
      { name: 'C', registration: '3', role: 'r', company: 'Outra', unit: 'u', documents: {} },
    ]);
    state.authorizedTeam.set([
      { name: 'A', registration: '1', role: 'r', company: 'Exemplo', items: [] },
      { name: 'B', registration: '2', role: 'r', company: 'Alfa', items: [] },
    ]);
    expect(state.executingCompanies()).toBe('Alfa, Exemplo');
  });

  const FIT = { ASO: '2999-01-01', 'NR-33': '2999-01-01' };
  const badge = (name: string, registration: string) => ({ name, registration, role: 'r', company: 'X', items: [] });
  function onEquipe() {
    const state = onAtividade();
    state.teamMembers.set([
      { name: 'Jonas', registration: '1', role: 'r', company: 'X', unit: 'u', documents: FIT },
      { name: 'Marcos', registration: '2', role: 'r', company: 'X', unit: 'u', documents: FIT },
      { name: 'Sem NR', registration: '3', role: 'r', company: 'X', unit: 'u', documents: { ASO: '2999-01-01' } },
    ]);
    state.stepIndex.set(state.steps().indexOf('qr'));
    return state;
  }
  const add = (state: ReturnType<typeof onEquipe>, role: 'equipe' | 'vigia', name: string, registration: string) => {
    state.addingRole.set(role);
    state.currentBadge.set(badge(name, registration));
    state.confirmAddCurrentBadge();
  };

  it('em espaço confinado exige um vigia designado (NR-33) antes de avançar da equipe', () => {
    const state = onEquipe();
    add(state, 'equipe', 'Jonas', '1');
    expect(state.canAdvance()).toBe(false);

    add(state, 'vigia', 'Marcos', '2');
    expect(state.canAdvance()).toBe(true);
  });

  it('não adiciona quem está sem o treinamento da área, nem o vigia em outra função', () => {
    const state = onEquipe();
    add(state, 'equipe', 'Sem NR', '3');
    expect(state.authorizedTeam()).toEqual([]);
    expect(state.memberProblems('3')).toEqual(['NR-33 não cadastrado']);

    add(state, 'equipe', 'Jonas', '1');
    add(state, 'vigia', 'Jonas', '1');
    expect(state.vigiaTeam()).toEqual([]);
  });

  it('só aceita "NA" nos itens "quando aplicável"', () => {
    const state = onAtividade();
    state.setChecklistAnswer('epi:0:0', 'na');
    state.setChecklistAnswer('confinado:0:1', 'na');
    expect(state.checklistState()).toEqual({ 'confinado:0:1': 'na' });
  });

  it('diz o que falta em cada etapa', () => {
    const state = onAtividade();
    expect(state.advanceProblem()).toEqual({ text: 'Escreva o que vai ser feito.', target: '[data-field="descricao"]' });

    const equipe = onEquipe();
    expect(equipe.advanceProblem()?.target).toBe('[data-role="equipe"]');
    add(equipe, 'equipe', 'Jonas', '1');
    expect(equipe.advanceProblem()?.target).toBe('[data-role="vigia"]');
    add(equipe, 'vigia', 'Marcos', '2');
    expect(equipe.advanceProblem()).toBeNull();
  });

  it('não avança se ninguém da equipe tem como assinar (sem PIN e sem telefone)', () => {
    const state = onEquipe();
    state.teamMembers.update((list) => list.map((m) => ({ ...m, canSign: false })));
    add(state, 'equipe', 'Jonas', '1');
    add(state, 'vigia', 'Marcos', '2');
    expect(state.advanceProblem()?.text).toContain('consegue assinar');
    expect(state.canAdvance()).toBe(false);
  });

  it('anota a leitura do ar ao concluir a etapa, sem botão à parte', () => {
    const state = onAtividade();
    state.stepIndex.set(state.steps().indexOf('gases'));
    expect(state.advanceProblem()?.target).toBe('[data-gas="o2"]');
    state.setGasInput('o2', '20.9');
    state.setGasInput('co', '0');
    state.setGasInput('h2s', '0');
    state.setGasInput('lel', '40');
    expect(state.advanceProblem()?.target).toBe('[data-gas="lel"]');
    state.setGasInput('lel', '0');
    state.advance();
    expect(state.currentStep()).toBe('qr');
    expect(state.gasReadingsLog()[0].text).toContain('O₂ 20.9%');
  });

  it('recusa término previsto além de 12 horas', () => {
    const state = onAtividade();
    state.setField('descricao', 'Limpeza do silo');
    const now = new Date();
    const past = new Date(now.getTime() - 60_000);
    state.setField('fim', `${String(past.getHours()).padStart(2, '0')}:${String(past.getMinutes()).padStart(2, '0')}`);
    expect(state.validityProblem()).not.toBeNull();
    expect(state.canAdvance()).toBe(false);
  });
});

describe('PetStateService — foto do local depois da emissão', () => {
  const login = { accessToken: 't', user: authenticatedUser({}) } as LoginResult;
  const DATA_URL = 'data:image/jpeg;base64,/9j/4AAQ';

  it('marca falha sem perder a foto e envia de novo ao tentar outra vez', async () => {
    const { state, workPermitsApi } = createState(login);
    const emitted = { id: 'PET-2026-0500', photoMime: 'image/jpeg' };
    state.pets.set([{ id: 'PET-2026-0500' } as never]);
    state.emittedPetId.set('PET-2026-0500');
    state.setSitePhoto(DATA_URL);
    const upload = (id: string) => (state as unknown as { uploadSitePhoto(id: string): Promise<void> }).uploadSitePhoto(id);

    await upload('PET-2026-0500');
    expect(state.photoUploadState()).toBe('failed');
    expect(state.sitePhoto()).toBe(DATA_URL);

    workPermitsApi.uploadPhoto.mockImplementation(() => of(emitted) as never);
    state.retryPhotoUpload();
    await new Promise((r) => setTimeout(r));

    expect(workPermitsApi.uploadPhoto).toHaveBeenCalledTimes(2);
    expect(state.photoUploadState()).toBe('ok');
    expect(state.pets()[0]).toEqual(emitted);
  });

  it('não envia nada quando não há foto', async () => {
    const { state, workPermitsApi } = createState(login);
    await (state as unknown as { uploadSitePhoto(id: string): Promise<void> }).uploadSitePhoto('PET-1');
    expect(workPermitsApi.uploadPhoto).not.toHaveBeenCalled();
    expect(state.photoUploadState()).toBeNull();
  });
});

describe('PetStateService — modo guiado', () => {
  const login: LoginResult = { accessToken: 't', user: authenticatedUser({}) } as LoginResult;
  const FIT = { ASO: '2999-01-01', 'NR-33': '2999-01-01' };
  const location = { id: 'l1', name: 'Silo 1', unit: 'Matelândia', riskAreas: ['confinado'] } as never;

  beforeEach(() => localStorage.clear());

  function loggedIn() {
    const created = createState(login);
    created.state.session.set(login as never);
    return created;
  }
  const storedDraft = () => {
    const { state } = loggedIn();
    state.goHome();
    return state.draft();
  };

  function guided() {
    const { state } = loggedIn();
    state.setGuided(true);
    state.startNewPet();
    return state;
  }

  function onGases() {
    const state = guided();
    state.selectCompanyLocation(location);
    state.stepIndex.set(state.steps().indexOf('gases'));
    return state;
  }

  it('pergunta um gás por tela e não passa de um valor perigoso', () => {
    const state = onGases();
    expect(state.guidedPageList().map((p) => p.kind)).toEqual(['ar', 'ar', 'ar', 'ar']);
    state.setGasInput('o2', '17');
    expect(state.guidedProblem()?.text).toContain('perigoso');
    state.guidedNext();
    expect(state.guidedPage()).toBe(0);

    state.setGasInput('o2', '20.9');
    state.guidedNext();
    expect(state.guidedPage()).toBe(1);
  });

  it('na última tela da etapa vale a trava da etapa inteira', () => {
    const state = onGases();
    state.guidedPage.set(3);
    state.setGasInput('lel', '0');
    expect(state.guidedProblem()?.text).toContain('Falta medir');
    state.guidedNext();
    expect(state.currentStep()).toBe('gases');
  });

  it('pergunta uma coisa por tela, sem resposta pronta, e NÃO trava', () => {
    const state = guided();
    state.selectCompanyLocation(location);
    state.stepIndex.set(state.steps().indexOf('check'));
    const first = state.currentGuidedPage();
    expect(first?.kind).toBe('pergunta');
    if (first?.kind !== 'pergunta') return;
    expect(state.checklistAnswer(first.key)).toBeUndefined();
    expect(state.guidedProblem()).not.toBeNull();

    state.setChecklistAnswer(first.key, 'nao');
    expect(state.guidedProblem()?.text).toContain('não comece');

    state.setChecklistAnswer(first.key, 'sim');
    state.guidedNext();
    expect(state.guidedPage()).toBe(1);
  });

  it('não deixa conferir com pergunta pulada', () => {
    const state = guided();
    state.selectCompanyLocation(location);
    state.stepIndex.set(state.steps().indexOf('check'));
    state.guidedPage.set(state.guidedPageList().length - 1);
    expect(state.currentGuidedPage()?.kind).toBe('conferir');
    expect(state.guidedProblem()?.text).toContain('Faltam responder');
  });

  it('exige o vigia na tela dele em espaço confinado', () => {
    const state = guided();
    state.selectCompanyLocation(location);
    state.stepIndex.set(state.steps().indexOf('qr'));
    state.guidedPage.set(1);
    expect(state.guidedProblem()?.text).toContain('vigiando');
  });

  it('voltar cai na última tela da etapa anterior', () => {
    const state = guided();
    state.selectCompanyLocation(location);
    state.stepIndex.set(state.steps().indexOf('qr'));
    state.guidedBack();
    expect(state.currentStep()).toBe('gases');
    expect(state.guidedPage()).toBe(3);
  });

  it('mostra os perigos de uma área por tela e só avança com a medida confirmada', () => {
    const state = guided();
    state.selectCompanyLocation(location);
    state.stepIndex.set(state.steps().indexOf('riscos'));
    expect(state.guidedPageList().map((p) => p.kind)).toEqual(['cuidados']);
    expect(state.guidedProblem()?.text).toContain('Marque');

    state.toggleHazard('confinado:ar');
    expect(state.guidedProblem()?.text).toContain('Confirme');
    state.updateHazard('confinado:ar', { confirmed: true });
    expect(state.guidedProblem()).toBeNull();
    expect(state.openingContentSnapshot()['hazards']).toHaveLength(1);
  });

  it('pede o motivo quando o oxigênio se afasta de 20,9%', () => {
    const state = onGases();
    state.setGasInput('o2', '20.2');
    expect(state.guidedProblem()?.text).toContain('motivo');
    state.o2Cause.set('Ar úmido, ventilação ligada');
    expect(state.guidedProblem()).toBeNull();
    expect(state.openingContentSnapshot()['o2Cause']).toBe('Ar úmido, ventilação ligada');

    state.setGasInput('o2', '20.9');
    expect(state.openingContentSnapshot()['o2Cause']).toBeNull();
  });

  it('em espaço confinado o vigia também assina', () => {
    const state = guided();
    state.selectCompanyLocation(location);
    state.stepIndex.set(state.steps().indexOf('sig'));
    expect(state.guidedPageList()).toHaveLength(3);
    state.setTechnicianSigned(true);
    state.setExecutorSigned(true);
    expect(state.advanceProblem()?.text).toContain('vigiando');
    state.watchSigned.set(true);
    expect(state.advanceProblem()).toBeNull();
  });

  it('sem capacitação de supervisor não passa das assinaturas em espaço confinado', () => {
    const state = guided();
    state.selectCompanyLocation(location);
    state.emitterStatus.set({ supervisor: false, validUntil: null, problem: 'NR-33 Supervisor vencido' });
    state.stepIndex.set(state.steps().indexOf('sig'));
    expect(state.guidedProblem()?.text).toContain('Supervisor');
  });

  it('guarda a escolha do modo no aparelho', () => {
    guided();
    expect(createState(login).state.guided()).toBe(true);
  });

  it('retoma o rascunho sem perigos, medição nem checklist, parando nos perigos', async () => {
    const state = guided();
    state.teamMembers.set([{ name: 'Jonas', registration: '1', role: 'r', company: 'X', unit: 'u', documents: FIT }]);
    state.selectCompanyLocation(location);
    state.setField('descricao', 'Limpar');
    state.authorizedTeam.set([{ name: 'Jonas', registration: '1', role: 'r', company: 'X', items: [] }]);
    state.setGasInput('o2', '20.9');
    state.setChecklistAnswer('epi:0:0', 'sim');
    state.stepIndex.set(state.steps().indexOf('check'));
    state.autosaveDraft();
    state.goHome();
    expect(state.draft()?.team.equipe).toEqual(['1']);
    expect(JSON.stringify(state.draft())).not.toContain('20.9');

    await state.resumeDraft();
    expect(state.currentStep()).toBe('riscos');
    expect(state.hazards()).toEqual([]);
    expect(state.fields().descricao).toBe('Limpar');
    expect(state.authorizedTeam().map((b) => b.registration)).toEqual(['1']);
    expect(state.gasInputs().o2).toBe('');
    expect(state.checklistState()).toEqual({});
  });

  it('apaga o rascunho ao sair, mas não quando só a sessão expira', () => {
    const save = () => {
      const { state, authToken } = loggedIn();
      state.startNewPet();
      state.selectCompanyLocation(location);
      state.autosaveDraft();
      return { state, authToken };
    };
    const expired = save();
    (expired.authToken.onUnauthorized as jest.Mock).mock.calls[0][0]();
    expect(storedDraft()).not.toBeNull();

    save().state.logout();
    expect(storedDraft()).toBeNull();
  });
});
