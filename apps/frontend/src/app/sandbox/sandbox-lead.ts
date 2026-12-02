/** Dados opcionais da empresa, preenchidos ao sair do sandbox. */
export interface SandboxLeadDetails {
  name: string;
  company: string;
  jobTitle: string;
  phone: string;
  segment: string;
  size: string;
  goal: string;
}

export const EMPTY_LEAD_DETAILS: SandboxLeadDetails = {
  name: '',
  company: '',
  jobTitle: '',
  phone: '',
  segment: '',
  size: '',
  goal: '',
};

export const SEGMENTS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'agroindustria', label: 'Agroindústria' },
  { value: 'cooperativa', label: 'Cooperativa' },
  { value: 'alimentos', label: 'Alimentos e bebidas' },
  { value: 'industria', label: 'Indústria / manufatura' },
  { value: 'construcao', label: 'Construção e manutenção industrial' },
  { value: 'mineracao-energia', label: 'Mineração / energia' },
  { value: 'outro', label: 'Outro' },
];

export const SIZES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'ate-50', label: 'Até 50 funcionários' },
  { value: '51-200', label: '51 a 200 funcionários' },
  { value: '201-1000', label: '201 a 1.000 funcionários' },
  { value: 'mais-1000', label: 'Mais de 1.000 funcionários' },
];

export function hasLeadDetails(d: SandboxLeadDetails): boolean {
  return Object.values(d).some((v) => v.trim() !== '');
}

/** Corpo enviado ao servidor: só os campos preenchidos, aparados. */
export function buildLeadDetailsPayload(email: string, d: SandboxLeadDetails): Record<string, string> {
  const payload: Record<string, string> = { email };
  for (const [key, value] of Object.entries(d)) {
    const v = value.trim();
    if (v) payload[key] = v;
  }
  return payload;
}
