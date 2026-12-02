import { Injectable } from '@angular/core';
import { AuthTokenService } from '../pet/services/auth-token.service';
import { SandboxBackend } from './sandbox-backend';
import {
  APP_SESSION_KEY,
  activateSandboxFlag,
  deactivateSandboxFlag,
  isSandboxActive,
} from './sandbox-flag';
import { buildSeed } from './sandbox-seed';

const PROFILE_KEY = 'pet-sandbox.profile';
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
import { SandboxData, SandboxProfile } from './sandbox-types';

const DATA_KEY = 'pet-sandbox.data.v1';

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

  constructor(private readonly authToken: AuthTokenService) {}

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

  /** Liga o sandbox neste navegador e abre a sessão do perfil escolhido. */
  enter(profile: SandboxProfile): void {
    activateSandboxFlag();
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
    try {
      sessionStorage.setItem(APP_SESSION_KEY, JSON.stringify(session));
    } catch {
      // sem sessionStorage a sessão não sobrevive ao recarregar a página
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
    deactivateSandboxFlag();
    this.backend = null;
  }
}
