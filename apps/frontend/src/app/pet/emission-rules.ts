// Regras de emissão da PET na tela. Espelho de
// apps/backend/src/app/work-permits/emission-rules.ts, onde elas valem de verdade.
import { ChecklistAnswer, ChecklistGroupView, Pet, PetTeamMember, RiskAreaId, riskAreaNr } from './pet-mock-data';

/** Únicos itens que aceitam "não se aplica": os que dizem "quando aplicável". */
export const NOT_APPLICABLE_KEYS: ReadonlySet<string> = new Set(['confinado:0:1', 'confinado:0:2', 'confinado:4:0']);

export const DEFAULT_VALIDITY_MINUTES = 8 * 60;
export const MAX_VALIDITY_MINUTES = 12 * 60;

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const SUPERVISOR_DOCUMENT = 'NR-33 Supervisor';
export const O2_REFERENCE = 20.9;
export const O2_TOLERANCE = 0.2;

/** Oxigênio longe de 20,9% pede a causa, mesmo dentro da faixa permitida. */
export function needsO2Cause(o2: number): boolean {
  return Math.abs(Math.round(o2 * 100) - Math.round(O2_REFERENCE * 100)) > Math.round(O2_TOLERANCE * 100);
}

/** Documentos exigidos (ASO e treinamento de cada área) que faltam ou venceram. */
export function documentProblems(
  documents: Record<string, string> | undefined,
  areas: RiskAreaId[],
  now = new Date(),
): string[] {
  const today = localDate(now);
  return ['ASO', ...areas.map(riskAreaNr)].flatMap((code) => {
    const date = documents?.[code];
    if (!date) return [`${code} não cadastrado`];
    return String(date).slice(0, 10) < today ? [`${code} vencido`] : [];
  });
}

export function teamCompositionProblem(areas: RiskAreaId[], team: PetTeamMember[]): string | null {
  if (!team.some((m) => m.petRole === 'equipe')) return 'Adicione quem vai executar o serviço';
  if (areas.includes('confinado') && !team.some((m) => m.petRole === 'vigia')) {
    return 'Espaço confinado exige um vigia (NR-33) — adicione o vigia';
  }
  const watcher = team.find(
    (m) => m.petRole === 'vigia' && team.some((o) => o.registration === m.registration && o.petRole !== 'vigia'),
  );
  return watcher ? `${watcher.name} é vigia e não pode ter outra função na mesma PET` : null;
}

export function checklistProblem(
  groups: ChecklistGroupView[],
  answers: Record<string, ChecklistAnswer> | undefined,
): string | null {
  const missing = groups.flatMap((g) => g.items).filter((item) => answers?.[item.key] === undefined).length;
  if (missing > 0) return `Checklist incompleto: ${missing} item(ns) sem resposta`;
  if (Object.values(answers ?? {}).some((a) => a === 'nao')) return 'Checklist com item marcado como NÃO';
  if (Object.entries(answers ?? {}).some(([k, a]) => a === 'na' && !NOT_APPLICABLE_KEYS.has(k))) {
    return '"Não se aplica" só é aceito nos itens marcados como "quando aplicável"';
  }
  return null;
}

/** Término previsto (HH:mm, nas próximas 12 h) ou 8 h a partir de agora; null se inválido. */
export function computeValidUntil(plannedEnd: string | null | undefined, now = new Date()): Date | null {
  if (!plannedEnd) return new Date(now.getTime() + DEFAULT_VALIDITY_MINUTES * 60_000);
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(plannedEnd);
  if (!match) return null;
  const current = now.getHours() * 60 + now.getMinutes();
  const minutes = (Number(match[1]) * 60 + Number(match[2]) - current + 1440) % 1440;
  if (minutes === 0 || minutes > MAX_VALIDITY_MINUTES) return null;
  return new Date(Math.floor(now.getTime() / 60_000) * 60_000 + minutes * 60_000);
}

export function isExpired(pet: Pick<Pet, 'status' | 'validUntil'>, now = Date.now()): boolean {
  return pet.status !== 'fechada' && !!pet.validUntil && Date.parse(pet.validUntil) <= now;
}
