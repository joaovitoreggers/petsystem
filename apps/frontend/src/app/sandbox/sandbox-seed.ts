import { HAZARD_CATALOG } from '../pet/hazards';
import { Pet, RiskAreaId } from '../pet/pet-mock-data';
import { WorkPermitSignature } from '../pet/services/work-permit-signatures-api.service';
import { SandboxData, SandboxTeamMember, SandboxUser } from './sandbox-types';

export const DEMO_PASSWORD = 'demo1234';

const pad = (n: number) => String(n).padStart(2, '0');

function isoDaysFromToday(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

/** Dados de partida do sandbox: sempre relativos a hoje, para nunca parecerem velhos. */
export function buildSeed(): SandboxData {
  const year = new Date().getFullYear();
  const nowIso = new Date().toISOString();
  const groupId = newId();
  const otherGroupId = newId();
  const branches = [
    { id: newId(), companyGroupId: groupId, name: 'Matelândia', createdAt: nowIso },
    { id: newId(), companyGroupId: groupId, name: 'Medianeira', createdAt: nowIso },
    { id: newId(), companyGroupId: groupId, name: 'Cascavel', createdAt: nowIso },
    { id: newId(), companyGroupId: otherGroupId, name: 'Planta Sul', createdAt: nowIso },
  ];
  const [matelandia, medianeira] = branches;

  const user = (
    name: string,
    email: string,
    role: string,
    group: string | null,
    branch: string | null,
    phone: string,
  ): SandboxUser => ({
    id: newId(),
    name,
    email,
    password: DEMO_PASSWORD,
    role,
    phone,
    companyGroupId: group,
    branchId: branch,
  });
  const users: SandboxUser[] = [
    user('Carla Mendes', 'plataforma@demo.pitantech', 'platform-admin', null, null, '+5545999990011'),
    { ...user('Rafael Almeida', 'admin@demo.pitantech', 'admin', groupId, null, '+5545999990012'), teamMemberRegistration: '10346' },
    { ...user('Juliana Prado', 'gestor@demo.pitantech', 'gestor', groupId, null, '+5545999990013'), teamMemberRegistration: '10350' },
    { ...user('Marcos Oliveira', 'tecnico@demo.pitantech', 'tecnico', groupId, matelandia.id, '+5545999990014'), teamMemberRegistration: '10362' },
    user('Paulo Ribeiro', 'portaria@demo.pitantech', 'porteiro', groupId, matelandia.id, '+5545999990015'),
  ];

  const member = (
    registration: string,
    name: string,
    role: string,
    company: string,
    unit: string,
    docs: Record<string, number>,
    extra: Partial<SandboxTeamMember> = {},
  ): SandboxTeamMember => ({
    registration,
    name,
    role,
    company,
    unit,
    documents: Object.fromEntries(Object.entries(docs).map(([k, d]) => [k, isoDaysFromToday(d)])),
    phone: null,
    pin: null,
    ...extra,
  });
  const coop = 'Cooperativa Demo';
  const metal = 'Metal Serv Ltda';
  const brigada = 'Brigada Segura';
  const company = (name: string, isThirdParty = false) => ({ id: newId(), name, isThirdParty });
  const companies = [company(coop), company(metal, true), company(brigada, true)];
  const team = (companyName: string, name: string) => ({
    id: newId(),
    companyId: companies.find((c) => c.name === companyName)?.id ?? '',
    name,
  });
  const workTeams = [
    team(coop, 'Operação'),
    team(coop, 'Manutenção'),
    team(coop, 'SESMT'),
    team(metal, 'Terceirizados'),
    team(brigada, 'Resgate'),
  ];
  const link = (companyName: string, teamName: string) => ({
    companyId: companies.find((c) => c.name === companyName)?.id ?? null,
    teamId: workTeams.find((t) => t.name === teamName && t.companyId === companies.find((c) => c.name === companyName)?.id)?.id ?? null,
  });
  const teamMembers: SandboxTeamMember[] = [
    member('10231', 'Anderson Pereira', 'Operador de silo', coop, 'Matelândia', { ASO: 210, 'NR-33': 340, 'NR-35': 300 }, { pin: '1234', phone: '+5545999990001', ...link(coop, 'Operação') }),
    member('10244', 'Beatriz Lima', 'Técnica de segurança', coop, 'Matelândia', { ASO: 150, 'NR-33': 400, 'NR-35': 380, 'NR-10': 220 }, { pin: '4321', phone: '+5545999990002', ...link(coop, 'SESMT') }),
    member('10258', 'Carlos Nogueira', 'Eletricista', coop, 'Medianeira', { ASO: 25, 'NR-10': 18, 'NR-35': 260 }, { pin: '2468', ...link(coop, 'Manutenção') }),
    member('10277', 'Daniela Souza', 'Mecânica industrial', coop, 'Medianeira', { ASO: 120, 'NR-12': 200, 'NR-35': -12 }, link(coop, 'Manutenção')),
    member('10291', 'Eduardo Martins', 'Soldador', metal, 'Matelândia', { ASO: 90, 'NR-18': 150, 'NR-33': 28 }, { isThirdParty: true, pin: '1357', ...link(metal, 'Terceirizados') }),
    member('10305', 'Fernanda Rocha', 'Vigia de espaço confinado', coop, 'Cascavel', { ASO: 300, 'NR-33': 310 }, { pin: '5678', phone: '+5545999990003', ...link(coop, 'Operação') }),
    member('10319', 'Gustavo Teixeira', 'Resgatista', brigada, 'Matelândia', { ASO: 80, 'NR-33': 60, 'NR-35': 55 }, { isThirdParty: true, ...link(brigada, 'Resgate') }),
    member('10333', 'Helena Duarte', 'Operadora de caldeira', coop, 'Medianeira', { ASO: -5, 'NR-13': 120 }, link(coop, 'Operação')),
    // Cadastros dos usuários da demonstração: é o que permite liberar espaço confinado.
    member('10346', 'Rafael Almeida', 'Supervisor de entrada', coop, 'Matelândia', { ASO: 200, 'NR-33': 300, 'NR-33 Supervisor': 300 }, link(coop, 'SESMT')),
    member('10350', 'Juliana Prado', 'Supervisora de entrada', coop, 'Matelândia', { ASO: 200, 'NR-33': 300, 'NR-33 Supervisor': 300 }, link(coop, 'SESMT')),
    member('10362', 'Marcos Oliveira', 'Supervisor de entrada', coop, 'Matelândia', { ASO: 200, 'NR-33': 300, 'NR-33 Supervisor': 300 }, link(coop, 'SESMT')),
  ];

  const locations = [
    { id: newId(), name: 'Silo de milho 04', riskAreas: ['confinado'] as RiskAreaId[], unit: 'Matelândia', branchId: matelandia.id },
    { id: newId(), name: 'Casa de caldeiras 02', riskAreas: ['confinado', 'altura'] as RiskAreaId[], unit: 'Matelândia', branchId: matelandia.id },
    { id: newId(), name: 'Elevatória da ETE', riskAreas: ['confinado', 'eletrico'] as RiskAreaId[], unit: 'Medianeira', branchId: medianeira.id },
    { id: newId(), name: 'Torre de resfriamento', riskAreas: ['altura'] as RiskAreaId[], unit: 'Medianeira', branchId: medianeira.id },
    { id: newId(), name: 'Subestação principal', riskAreas: ['eletrico'] as RiskAreaId[], unit: 'Cascavel', branchId: null },
  ];

  const contacts = [
    { id: newId(), name: 'Brigada de emergência — plantão', phone: '+5545999991001' },
    { id: newId(), name: 'Segurança do trabalho (SESMT)', phone: '+5545999991002' },
    { id: newId(), name: 'Coordenação da unidade', phone: '+5545999991003' },
  ];

  const checklistItems = [
    { id: newId(), riskAreaId: 'confinado' as RiskAreaId, label: 'Ventilação forçada instalada e ligada' },
    { id: newId(), riskAreaId: 'confinado' as RiskAreaId, label: 'Plano de resgate conhecido pela equipe' },
    { id: newId(), riskAreaId: 'altura' as RiskAreaId, label: 'Ponto de ancoragem inspecionado' },
  ];

  let seq = 0;
  const signatures: WorkPermitSignature[] = [];
  const pet = (
    daysAgo: number,
    start: string,
    areas: RiskAreaId[],
    location: string,
    unit: string,
    status: Pet['status'],
    technician: string,
    teamSize: number,
    gas: Pet['gas'],
    extra: Partial<Pet> = {},
  ): Pet => {
    seq += 1;
    const id = `PET-${year}-${String(seq).padStart(4, '0')}`;
    const [h, m] = start.split(':').map(Number);
    const durationMinutes = status === 'aberta' || (status === 'alarme' && !extra.end) ? undefined : 90 + seq * 7;
    const end =
      durationMinutes !== undefined
        ? `${pad(Math.floor((h * 60 + m + durationMinutes) / 60) % 24)}:${pad((h * 60 + m + durationMinutes) % 60)}`
        : '';
    const closed = status === 'fechada' || status === 'ocorrencia';
    const text = gas
      ? `O₂ ${gas.o2.toFixed(1)}% · CO ${gas.co.toFixed(0)} ppm · H₂S ${gas.h2s.toFixed(1)} ppm · LEL ${gas.lel.toFixed(0)}%`
      : '';
    const result: Pet = {
      id,
      areas,
      location,
      unit,
      teamSize,
      date: isoDaysFromToday(-daysAgo),
      start,
      end: closed ? end : '',
      timeLabel: start,
      technician,
      status: status === 'alarme' ? 'aberta' : status,
      alarm: status === 'alarme',
      coordinates: '-24.2467, -53.8452',
      gas,
      readings: gas ? [{ time: start, text }] : [],
      durationMinutes: closed ? durationMinutes : undefined,
      closedBy: closed ? technician : undefined,
      description: 'Inspeção e limpeza programada',
      serviceType: 'Manutenção preventiva',
      executingCompany: 'Cooperativa Demo',
      hazards: areas.map((area) => ({ ...HAZARD_CATALOG[area][0] })),
      validUntil: closed ? undefined : new Date(Date.now() + 8 * 3_600_000).toISOString(),
      ...extra,
    };
    for (const [petRole, signer] of [
      ['emitente', technician],
      ['executante', teamMembers[seq % teamMembers.length].name],
    ] as const) {
      signatures.push({
        id: newId(),
        workPermitId: id,
        draftId: null,
        petRole,
        lifecycleEvent: 'abertura',
        signerName: signer,
        method: petRole === 'emitente' ? 'biometria' : 'cracha_pin',
        geolocation: null,
        signedAt: new Date(`${result.date}T${start}:00`).toISOString(),
      });
    }
    return result;
  };

  const safe = { o2: 20.9, co: 3, h2s: 0.4, lel: 0 };
  const alarmAlert = {
    gas: 'h2s' as const,
    value: 11.4,
    limitText: 'máx. 8 ppm',
    message: 'H₂S em 11.4 ppm, acima do limite de 8 ppm.',
    timestamp: '08:40',
  };
  const pets: Pet[] = [
    pet(13, '07:30', ['confinado'], 'Silo de milho 04', 'Matelândia', 'fechada', 'Marcos Oliveira', 3, safe),
    pet(12, '13:10', ['altura'], 'Torre de resfriamento', 'Medianeira', 'fechada', 'Marcos Oliveira', 2, undefined),
    pet(11, '08:00', ['eletrico'], 'Subestação principal', 'Cascavel', 'fechada', 'Marcos Oliveira', 2, undefined),
    pet(9, '09:15', ['confinado', 'altura'], 'Casa de caldeiras 02', 'Matelândia', 'fechada', 'Marcos Oliveira', 4, safe),
    pet(8, '07:45', ['confinado'], 'Elevatória da ETE', 'Medianeira', 'ocorrencia', 'Marcos Oliveira', 3, { o2: 18.9, co: 12, h2s: 3.1, lel: 2 }, {
      atmosphereAlerts: [{ gas: 'o2', value: 18.9, limitText: '19.5–23 %', message: 'O₂ em 18.9 %, abaixo do mínimo de 19.5 %.', timestamp: '07:52' }],
      closeReason: 'Evacuação preventiva por baixa concentração de oxigênio',
    }),
    pet(7, '10:20', ['maquinas'], 'Linha de envase 03', 'Medianeira', 'fechada', 'Marcos Oliveira', 2, undefined),
    pet(5, '08:30', ['confinado'], 'Silo de milho 04', 'Matelândia', 'fechada', 'Marcos Oliveira', 3, safe),
    pet(5, '14:00', ['altura'], 'Torre de resfriamento', 'Medianeira', 'fechada', 'Marcos Oliveira', 2, undefined),
    pet(4, '09:00', ['confinado', 'eletrico'], 'Elevatória da ETE', 'Medianeira', 'fechada', 'Marcos Oliveira', 3, safe),
    pet(3, '07:50', ['eletrico'], 'Subestação principal', 'Cascavel', 'fechada', 'Marcos Oliveira', 2, undefined),
    pet(3, '13:30', ['confinado'], 'Silo de milho 04', 'Matelândia', 'fechada', 'Marcos Oliveira', 3, safe),
    pet(2, '08:10', ['altura'], 'Torre de resfriamento', 'Medianeira', 'fechada', 'Marcos Oliveira', 2, undefined),
    pet(1, '09:40', ['confinado', 'altura'], 'Casa de caldeiras 02', 'Matelândia', 'fechada', 'Marcos Oliveira', 4, safe),
    // Em andamento hoje: uma normal e uma em alarme, para o painel nascer vivo.
    pet(0, '07:30', ['confinado'], 'Silo de milho 04', 'Matelândia', 'aberta', 'Marcos Oliveira', 3, safe, {
      team: [
        { name: 'Anderson Pereira', registration: '10231', role: 'Operador de silo', petRole: 'equipe' },
        { name: 'Fernanda Rocha', registration: '10305', role: 'Vigia de espaço confinado', petRole: 'vigia' },
        { name: 'Gustavo Teixeira', registration: '10319', role: 'Resgatista', petRole: 'resgate' },
      ],
    }),
    pet(0, '08:15', ['confinado', 'eletrico'], 'Elevatória da ETE', 'Medianeira', 'alarme', 'Marcos Oliveira', 2, { o2: 20.7, co: 6, h2s: 11.4, lel: 1 }, {
      atmosphereAlerts: [alarmAlert],
    }),
  ];

  return {
    version: 1,
    seededOn: isoDaysFromToday(0),
    groups: [
      { id: groupId, name: 'Cooperativa Agroindustrial Demo', createdAt: nowIso },
      { id: otherGroupId, name: 'Metalúrgica Exemplo', createdAt: nowIso },
    ],
    branches,
    users,
    teamMembers,
    companies,
    workTeams,
    locations,
    contacts,
    checklistItems,
    pets,
    signatures,
    alerts: [],
    pendingOtps: [],
  };
}
