// Catálogo de perigos e medidas de controle por área de risco (NR-33 33.5.6 c, d).
// Espelho em apps/frontend/src/app/pet/hazards.ts: o texto vai no conteúdo
// assinado e precisa ser igual dos dois lados. A redação deve ser aprovada pelo
// SESMT.
import { WorkPermitHazard } from './entities/work-permit.entity';

export const HAZARD_CATALOG: Readonly<Record<string, readonly WorkPermitHazard[]>> = {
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

const customId = (area: string) => `${area}:outro`;

/** O que impede os perigos informados; cada área marcada precisa de ao menos um. */
export function hazardProblem(areas: string[], hazards: WorkPermitHazard[] | undefined): string | null {
  const list = hazards ?? [];
  if (new Set(list.map((h) => h.id)).size !== list.length) return 'Perigo repetido';
  for (const item of list) {
    const area = item.id.split(':')[0];
    if (!areas.includes(area)) return 'Perigo de uma área que não está na PET';
    if (item.id === customId(area)) {
      if (!item.hazard.trim() || !item.control.trim()) return 'Descreva o perigo e a medida de controle';
      continue;
    }
    const known = (HAZARD_CATALOG[area] ?? []).find((h) => h.id === item.id);
    if (!known || known.hazard !== item.hazard || known.control !== item.control) {
      return 'Perigo fora do catálogo';
    }
  }
  const missing = areas.find((area) => !list.some((h) => h.id.startsWith(`${area}:`)));
  return missing ? 'Informe os perigos e as medidas de controle de cada área marcada' : null;
}
