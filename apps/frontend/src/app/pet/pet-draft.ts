// Rascunho da PET guardado no aparelho, para o preenchimento não se perder num
// recarregamento ou numa sessão que caiu. Guarda só o que se pode retomar:
// áreas, serviço, local e matrículas da equipe. Perigos confirmados, medição do
// ar, respostas do checklist, foto e assinaturas nunca são reaproveitadas.
import { RISK_AREAS, RiskAreaId, WizardStepId } from './pet-mock-data';
import { isSandboxActive } from '../sandbox/sandbox-flag';

export const DRAFT_TTL_MS = 12 * 60 * 60 * 1000;

export interface PetDraftFields {
  descricao: string;
  tipo: string;
  inicio: string;
  fim: string;
  local: string;
  unidade: string;
}

export interface PetDraft {
  savedAt: number;
  step: WizardStepId;
  areas: RiskAreaId[];
  fields: PetDraftFields;
  team: { equipe: string[]; vigia: string[]; resgate: string[] };
}

const FIELD_NAMES = ['descricao', 'tipo', 'inicio', 'fim', 'local', 'unidade'] as const;
const STEPS: WizardStepId[] = ['metodo', 'area', 'atividade', 'riscos', 'gases', 'qr', 'check', 'sig'];

// Uma chave por usuário: num aparelho compartilhado, o rascunho de um não aparece
// para o outro. O sandbox tem prefixo próprio.
function draftKey(userId: string): string {
  return `${isSandboxActive() ? 'pet-sandbox.' : 'pitantech.pet.'}draft.${userId}`;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, 50) : [];

/** O armazenamento do navegador não é confiável: só passa o que tem o formato esperado. */
function parseDraft(raw: string): PetDraft | null {
  const data = JSON.parse(raw) as Partial<PetDraft> | null;
  if (!data || typeof data.savedAt !== 'number' || !data.fields || !data.team) return null;
  const known = new Set<string>(RISK_AREAS.map((a) => a.id));
  const fields = {} as PetDraftFields;
  for (const name of FIELD_NAMES) {
    const value = data.fields[name];
    fields[name] = typeof value === 'string' ? value.slice(0, 2000) : '';
  }
  return {
    savedAt: data.savedAt,
    step: STEPS.includes(data.step as WizardStepId) ? (data.step as WizardStepId) : 'metodo',
    areas: strings(data.areas).filter((a): a is RiskAreaId => known.has(a)),
    fields,
    team: {
      equipe: strings(data.team.equipe),
      vigia: strings(data.team.vigia),
      resgate: strings(data.team.resgate),
    },
  };
}

export function loadDraft(userId: string, now = Date.now()): PetDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(userId));
    if (!raw) return null;
    const draft = parseDraft(raw);
    if (!draft || now - draft.savedAt >= DRAFT_TTL_MS) {
      localStorage.removeItem(draftKey(userId));
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

export function saveDraft(userId: string, draft: PetDraft): void {
  try {
    localStorage.setItem(draftKey(userId), JSON.stringify(draft));
  } catch {
    // armazenamento indisponível: o preenchimento segue só na memória
  }
}

export function removeDraft(userId: string): void {
  try {
    localStorage.removeItem(draftKey(userId));
  } catch {
    // nada guardado
  }
}
