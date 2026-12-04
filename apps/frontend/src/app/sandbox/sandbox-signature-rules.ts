/**
 * Espelho do que o back-end amarra à assinatura: o conteúdo assinado (ver
 * work-permits/opening-snapshot.ts e closing-snapshot.ts) e a comparação
 * estável dele (work-permit-signatures/canonical-snapshot.ts). No sandbox não
 * há o que provar criptograficamente, então compara-se o próprio texto.
 */
type Fields = Record<string, unknown>;

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Fields)
        .sort()
        .map((key) => [key, sortKeysDeep((value as Fields)[key])]),
    );
  }
  return value;
}

export function canonicalContent(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

export function openingContent(body: Fields): string {
  return canonicalContent({
    areas: body['areas'],
    location: body['location'],
    unit: body['unit'],
    teamSize: body['teamSize'],
    date: body['date'],
    start: body['start'],
    gas: body['gas'] ?? null,
    criticalAlerts: body['criticalAlerts'] ?? [],
    team: body['team'] ?? [],
    companyPhone: body['companyPhone'] ?? null,
    description: body['description'] ?? null,
    serviceType: body['serviceType'] ?? null,
    executingCompany: body['executingCompany'] ?? null,
    plannedStart: body['plannedStart'] ?? null,
    plannedEnd: body['plannedEnd'] ?? null,
    checklist: body['checklist'] ?? {},
    fireWatchRounds: body['fireWatchRounds'] ?? [],
    hazards: body['hazards'] ?? [],
    o2Cause: body['o2Cause'] ?? null,
  });
}

export function closingContent(workPermitId: string, body: Fields): string {
  return canonicalContent({
    workPermitId,
    end: body['end'],
    durationMinutes: body['durationMinutes'],
    reason: body['reason'] ?? null,
  });
}
