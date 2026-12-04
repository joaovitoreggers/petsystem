import { Injectable } from '@angular/core';
import { AuthTokenService } from '../pet/services/auth-token.service';
import { SandboxBackend } from './sandbox-backend';
import {
  SANDBOX_SESSION_KEY,
  isSandboxActive,
} from './sandbox-flag';
import { buildSeed } from './sandbox-seed';

const PROFILE_KEY = 'pet-sandbox.profile';
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
import { SandboxData, SandboxProfile } from './sandbox-types';

const DATA_KEY = 'pet-sandbox.data.v4';

const PROFILE_EMAIL: Record<SandboxProfile, string> = {
  'platform-admin': 'plataforma@demo.pitantech',
  admin: 'admin@demo.pitantech',
  gestor: 'gestor@demo.pitantech',
  tecnico: 'tecnico@demo.pitantech',
};

/**
 * Dono do sandbox deste visitante: os dados vivem só no localStorage do
 * navegador dele (individual por visitante, nunca no banco). `reset()`
 * volta ao conjunto inicial.
 */
@Injectable({ providedIn: 'root' })
export class SandboxService {
  private data: SandboxData | null = null;
  private backend: SandboxBackend | null = null;

  constructor(private readonly authToken: AuthTokenService) {
    // O link do vigia abre em outra aba: o que ela gravar (um alarme) precisa
    // aparecer aqui, e não ser apagado pela próxima gravação desta.
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (event) => {
        if (event.key === DATA_KEY && event.newValue && this.data) {
          Object.assign(this.data, JSON.parse(event.newValue) as SandboxData);
        }
      });
    }
  }

  get active(): boolean {
    return isSandboxActive();
  }

  getBackend(): SandboxBackend {
    if (!this.backend) {
      this.backend = new SandboxBackend(
        this.load(),
        () => this.save(),
        () => this.authToken.getToken(),
        typeof location !== 'undefined' ? location.origin : '',
      );
    }
    return this.backend;
  }

  private load(): SandboxData {
    if (this.data) return this.data;
    try {
      const raw = localStorage.getItem(DATA_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SandboxData;
        // Os dados de partida são relativos ao dia em que foram gerados: num
        // dia novo, recomeça para o painel não parecer velho.
        if (parsed?.version === 1 &&
          parsed.seededOn === todayIso() &&
          Array.isArray(parsed.companies)) {
          this.data = parsed;
          return parsed;
        }
      }
    } catch {
      // dados ilegíveis: recomeça do zero
    }
    this.data = buildSeed();
    this.save();
    return this.data;
  }

  private save(): void {
    if (!this.data) return;
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(this.data));
    } catch {
      // sem armazenamento (modo privado, cota): o sandbox segue só em memória
    }
  }

  /** Abre a sessão do perfil escolhido; o sistema em si fica em `/sandbox/pet`. */
  enter(profile: SandboxProfile): void {
    try {
      sessionStorage.setItem(PROFILE_KEY, profile);
    } catch {
      // sem sessionStorage: "reiniciar" volta ao perfil padrão
    }
    this.backend = null;
    const backend = this.getBackend();
    const email = PROFILE_EMAIL[profile];
    const user = this.load().users.find((u) => u.email === email);
    if (!user) return;
    const session = backend.loginAs(user.id);
    // Sem armazenamento não há como entrar: o erro sobe para a tela de entrada.
    sessionStorage.setItem(SANDBOX_SESSION_KEY, JSON.stringify(session));
  }

  /**
   * Os ids mudam quando os dados são gerados de novo (dia ou versão nova), e
   * uma aba já aberta fica com a sessão de um usuário que não existe mais:
   * tudo responde 401 e as telas ficam vazias. Reabre a mesma conta nos dados
   * atuais; sem sessão nenhuma, devolve `false`.
   */
  resumeSession(): boolean {
    try {
      const raw = sessionStorage.getItem(SANDBOX_SESSION_KEY);
      if (!raw) return false;
      const { user } = JSON.parse(raw) as { user?: { id?: string; email?: string } };
      const users = this.load().users;
      const same = users.find((u) => u.id === user?.id) ?? users.find((u) => u.email === user?.email);
      if (same) {
        sessionStorage.setItem(SANDBOX_SESSION_KEY, JSON.stringify(this.getBackend().loginAs(same.id)));
      } else {
        this.enter(this.currentProfile());
      }
      return true;
    } catch {
      return false;
    }
  }

  currentProfile(): SandboxProfile {
    try {
      const stored = sessionStorage.getItem(PROFILE_KEY) as SandboxProfile | null;
      if (stored && stored in PROFILE_EMAIL) return stored;
    } catch {
      // no-op
    }
    return 'admin';
  }

  /** Apaga as alterações do visitante e volta aos dados de partida. */
  reset(): void {
    this.data = null;
    this.backend = null;
    try {
      localStorage.removeItem(DATA_KEY);
    } catch {
      // no-op
    }
  }

  exit(): void {
    try {
      sessionStorage.removeItem(SANDBOX_SESSION_KEY);
      sessionStorage.removeItem(PROFILE_KEY);
    } catch {
      // no-op
    }
    this.backend = null;
  }
}
