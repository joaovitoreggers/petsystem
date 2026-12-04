/** Apto = nenhum documento (ASO/NR) vencido; o que vence hoje ainda vale. */
export function isFit(
  documents: Record<string, string>,
  now = new Date(),
  timeZone = process.env.APP_TIMEZONE || 'America/Sao_Paulo',
): boolean {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return Object.values(documents ?? {}).every((date) => !date || String(date).slice(0, 10) >= today);
}
