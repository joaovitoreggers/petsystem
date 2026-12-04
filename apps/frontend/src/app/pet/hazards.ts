// Perigos e medidas de controle por área de risco (NR-33 33.5.6 c, d).
// Espelho de apps/backend/src/app/work-permits/hazards.ts, onde a regra vale de
// verdade: o texto vai no conteúdo assinado e precisa ser igual dos dois lados.
import type { IconName } from '../shared/icon.component';
import { PetHazard, RiskAreaId, riskAreaPlain } from './pet-mock-data';

export const HAZARD_CATALOG: Readonly<Record<RiskAreaId, readonly PetHazard[]>> = {
  confinado: [
    { id: 'confinado:ar', hazard: 'Ar ruim ou falta de oxigênio', control: 'Medir o ar e ventilar' },
    { id: 'confinado:soterramento', hazard: 'Ser soterrado por grão ou material', control: 'Travar a entrada de material e usar linha de vida' },
    { id: 'confinado:fogo', hazard: 'Fogo ou explosão', control: 'Retirar fontes de faísca e usar equipamento próprio para área explosiva' },
    { id: 'confinado:maquina', hazard: 'Máquina ligar durante o serviço', control: 'Desligar a energia com cadeado e etiqueta' },
  ],
  altura: [
    { id: 'altura:queda', hazard: 'Queda de pessoa', control: 'Cinto preso em ponto de ancoragem' },
    { id: 'altura:objeto', hazard: 'Queda de ferramenta ou objeto', control: 'Isolar a área de baixo e prender as ferramentas' },
    { id: 'altura:tempo', hazard: 'Vento forte, chuva ou raio', control: 'Parar o serviço com mau tempo' },
  ],
  eletrico: [
    { id: 'eletrico:choque', hazard: 'Choque elétrico', control: 'Desligar, travar, testar e aterrar' },
    { id: 'eletrico:arco', hazard: 'Arco elétrico e queimadura', control: 'Roupa e proteção próprias para arco elétrico' },
  ],
  maquinas: [
    { id: 'maquinas:partida', hazard: 'Máquina ligar durante o serviço', control: 'Desligar a energia com cadeado e etiqueta' },
    { id: 'maquinas:prensar', hazard: 'Prender ou cortar parte do corpo', control: 'Parar as partes móveis e manter as proteções' },
  ],
  descarga: [
    { id: 'descarga:fogo', hazard: 'Fogo ou explosão', control: 'Aterrar, afastar faíscas e ter extintor ao lado' },
    { id: 'descarga:vazamento', hazard: 'Vazamento de produto', control: 'Conferir mangueiras e ter material de contenção' },
    { id: 'descarga:veiculo', hazard: 'Veículo se mover', control: 'Calçar as rodas e sinalizar' },
  ],
  naval: [
    { id: 'naval:queda', hazard: 'Queda ou afogamento', control: 'Colete, cinto e resgate preparado' },
    { id: 'naval:ar', hazard: 'Ar ruim em tanque ou porão', control: 'Medir o ar e ventilar' },
    { id: 'naval:fogo', hazard: 'Fogo ou explosão', control: 'Retirar fontes de faísca e ter extintor ao lado' },
  ],
  plataforma: [
    { id: 'plataforma:queda', hazard: 'Queda no mar ou de altura', control: 'Colete, cinto e resgate preparado' },
    { id: 'plataforma:gas', hazard: 'Vazamento de gás', control: 'Medir o ar e ter rota de fuga livre' },
    { id: 'plataforma:fogo', hazard: 'Fogo ou explosão', control: 'Controlar fontes de faísca e ter extintor ao lado' },
  ],
};

export const HAZARD_ICON: Readonly<Record<string, IconName>> = {
  'confinado:ar': 'gauge',
  'confinado:soterramento': 'tank',
  'confinado:fogo': 'flame',
  'confinado:maquina': 'gear',
  'altura:queda': 'ladder',
  'altura:objeto': 'wrench',
  'altura:tempo': 'alert',
  'eletrico:choque': 'bolt',
  'eletrico:arco': 'flame',
  'maquinas:partida': 'gear',
  'maquinas:prensar': 'alert',
  'descarga:fogo': 'flame',
  'descarga:vazamento': 'alert',
  'descarga:veiculo': 'truck',
  'naval:queda': 'anchor',
  'naval:ar': 'gauge',
  'naval:fogo': 'flame',
  'plataforma:queda': 'platform',
  'plataforma:gas': 'gauge',
  'plataforma:fogo': 'flame',
};

export const HAZARD_TEXT_MAX = 200;

export const customHazardId = (area: RiskAreaId) => `${area}:outro`;
export const hazardIcon = (id: string): IconName => HAZARD_ICON[id] ?? 'pencil';

/** O que foi marcado na tela: só vai para a PET depois de confirmada a medida. */
export interface HazardMark {
  confirmed: boolean;
  /** Só para o perigo escrito à mão. */
  hazard: string;
  control: string;
}

export type HazardMarks = Readonly<Record<string, HazardMark>>;

/** Perigos confirmados das áreas da PET, na ordem do catálogo (o escrito à mão por último). */
export function confirmedHazards(areas: RiskAreaId[], marks: HazardMarks): PetHazard[] {
  return areas.flatMap((area) => {
    const listed = HAZARD_CATALOG[area].filter((h) => marks[h.id]?.confirmed).map((h) => ({ ...h }));
    const custom = marks[customHazardId(area)];
    return custom?.confirmed && custom.hazard.trim() && custom.control.trim()
      ? [...listed, { id: customHazardId(area), hazard: custom.hazard.trim(), control: custom.control.trim() }]
      : listed;
  });
}

/** O que falta informar nos perigos de uma área; null libera. */
export function areaHazardProblem(area: RiskAreaId, marks: HazardMarks): string | null {
  const ids = [...HAZARD_CATALOG[area].map((h) => h.id), customHazardId(area)].filter((id) => marks[id]);
  if (ids.length === 0) return `Marque os perigos de "${riskAreaPlain(area)}".`;
  const custom = marks[customHazardId(area)];
  if (custom && !(custom.hazard.trim() && custom.control.trim())) return 'Escreva o outro perigo e o que fazer.';
  return ids.some((id) => !marks[id].confirmed) ? 'Confirme a medida de cada perigo marcado.' : null;
}
