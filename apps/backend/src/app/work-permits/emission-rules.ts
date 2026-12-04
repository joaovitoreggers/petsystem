import { WorkPermitChecklistAnswer, WorkPermitTeamMember } from './entities/work-permit.entity';

// Regras de emissão da PET. O assistente aplica as mesmas
// (apps/frontend/src/app/pet/emission-rules.ts); aqui valem de verdade,
// mesmo que a chamada não venha da tela.

/** Treinamento exigido por área de risco, além do ASO. */
export const AREA_TRAINING: Record<string, string> = {
  confinado: 'NR-33',
  altura: 'NR-35',
  eletrico: 'NR-10',
  maquinas: 'NR-12',
  descarga: 'NR-20',
  naval: 'NR-34',
  plataforma: 'NR-37',
};

/** Quantidade de itens de cada grupo fixo do checklist, na ordem da tela. */
export const CHECKLIST_GROUP_SIZES: Record<string, number[]> = {
  epi: [5],
  confinado: [6, 4, 7, 6, 1],
  altura: [4],
  naval: [4],
  plataforma: [4],
  descarga: [4],
  eletrico: [4],
  maquinas: [4],
};

/** Únicos itens que aceitam "não se aplica": os que dizem "quando aplicável". */
export const NOT_APPLICABLE_KEYS: ReadonlySet<string> = new Set(['confinado:0:1', 'confinado:0:2', 'confinado:4:0']);

const GAS_AREAS = new Set(['confinado', 'naval', 'plataforma']);

/** Documento que habilita quem libera uma entrada em espaço confinado (NR-33). */
export const SUPERVISOR_DOCUMENT = 'NR-33 Supervisor';

// NR-33 33.5.15.2: a referência do oxigênio é 20,9%; fora dela só se entra com
// causa conhecida e controlada. A folga cobre a oscilação do medidor.
export const O2_REFERENCE = 20.9;
export const O2_TOLERANCE = 0.2;

export function needsO2Cause(o2: number): boolean {
  // Em centésimos, para 21,1 - 20,9 não virar 0,20000000000000284.
  return Math.abs(Math.round(o2 * 100) - Math.round(O2_REFERENCE * 100)) > Math.round(O2_TOLERANCE * 100);
}

export const DEFAULT_VALIDITY_MINUTES = 8 * 60;
export const MAX_VALIDITY_MINUTES = 12 * 60;

const timeZone = () => process.env.APP_TIMEZONE || 'America/Sao_Paulo';

export function requiredDocuments(areas: string[]): string[] {
  return ['ASO', ...areas.map((a) => AREA_TRAINING[a]).filter(Boolean)];
}

/** Documentos exigidos que faltam ou venceram; o que vence hoje ainda vale. */
export function documentProblems(
  documents: Record<string, string> | undefined,
  areas: string[],
  now = new Date(),
): string[] {
  return requiredDocuments(areas).flatMap((code) => {
    const date = documents?.[code];
    if (!date) return [`${code} não cadastrado`];
    return isPastDate(date, now) ? [`${code} vencido`] : [];
  });
}

/** Validade já passada; o que vence hoje ainda vale. */
export function isPastDate(date: string, now = new Date()): boolean {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return String(date).slice(0, 10) < today;
}

export function requiresGas(areas: string[]): boolean {
  return areas.some((a) => GAS_AREAS.has(a));
}

export function unknownAreas(areas: string[]): string[] {
  return areas.filter((a) => !(a in AREA_TRAINING));
}

export function requiredChecklistKeys(areas: string[], customItemIds: string[]): string[] {
  const fixed = ['epi', ...areas].flatMap((area) =>
    (CHECKLIST_GROUP_SIZES[area] ?? []).flatMap((size, group) =>
      Array.from({ length: size }, (_, item) => `${area}:${group}:${item}`),
    ),
  );
  return [...fixed, ...customItemIds.map((id) => `custom:${id}`)];
}

export function checklistProblem(
  areas: string[],
  customItemIds: string[],
  answers: Record<string, WorkPermitChecklistAnswer> | undefined,
): string | null {
  const keys = requiredChecklistKeys(areas, customItemIds);
  const missing = keys.filter((k) => answers?.[k] === undefined).length;
  if (missing > 0) return `Checklist incompleto: ${missing} item(ns) sem resposta`;
  if (Object.values(answers ?? {}).some((a) => a !== 'sim' && a !== 'na')) {
    return 'Checklist com item marcado como NÃO ou com resposta inválida';
  }
  if (Object.entries(answers ?? {}).some(([k, a]) => a === 'na' && !NOT_APPLICABLE_KEYS.has(k))) {
    return '"Não se aplica" só é aceito nos itens marcados como "quando aplicável"';
  }
  return null;
}

export function teamCompositionProblem(areas: string[], team: WorkPermitTeamMember[]): string | null {
  if (!team.some((m) => m.petRole === 'equipe')) return 'Informe quem vai executar o serviço';
  if (areas.includes('confinado') && !team.some((m) => m.petRole === 'vigia')) {
    return 'Espaço confinado exige um vigia (NR-33)';
  }
  const seen = new Set<string>();
  for (const member of team) {
    const key = `${member.registration}:${member.petRole}`;
    if (seen.has(key)) return `${member.name} aparece duas vezes na mesma função`;
    seen.add(key);
  }
  const watcher = team.find(
    (m) => m.petRole === 'vigia' && team.some((o) => o.registration === m.registration && o.petRole !== 'vigia'),
  );
  return watcher ? `${watcher.name} é vigia e não pode ter outra função na mesma PET` : null;
}

/**
 * Até quando a PET vale: o término previsto (HH:mm, nas próximas 12 horas) ou
 * 8 horas a partir de agora. Não há prorrogação.
 */
export function computeValidUntil(plannedEnd: string | null | undefined, now = new Date()): Date | null {
  if (!plannedEnd) return new Date(now.getTime() + DEFAULT_VALIDITY_MINUTES * 60_000);
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(plannedEnd);
  if (!match) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone(),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const current = part('hour') * 60 + part('minute');
  const minutes = (Number(match[1]) * 60 + Number(match[2]) - current + 1440) % 1440;
  if (minutes === 0 || minutes > MAX_VALIDITY_MINUTES) return null;
  const startOfMinute = Math.floor(now.getTime() / 60_000) * 60_000;
  return new Date(startOfMinute + minutes * 60_000);
}

export function isExpired(permit: { status: string; validUntil?: Date | string | null }, now = new Date()): boolean {
  return permit.status !== 'fechada' && !!permit.validUntil && new Date(permit.validUntil).getTime() <= now.getTime();
}
