// Modo guiado: divide as etapas do assistente em telas de uma pergunta só.
// Aqui não há regra de segurança nova — cada tela só antecipa a trava da etapa,
// e quem libera o avanço continua sendo PetStateService.advanceProblem().
import {
  ChecklistGroupView,
  GAS_LIMITS,
  GasKey,
  PLAIN_CHECKLIST,
  PetTeamRole,
  RiskAreaId,
  WizardStepId,
  riskAreaPlain,
} from '../pet-mock-data';
import type { IconName } from '../../shared/icon.component';

export type GuidedPage =
  | { step: 'metodo'; kind: 'onde' }
  | { step: 'area'; kind: 'perigo' }
  | { step: 'atividade'; kind: 'servico' }
  | { step: 'atividade'; kind: 'horario' }
  | { step: 'riscos'; kind: 'cuidados'; areaId: RiskAreaId }
  | { step: 'gases'; kind: 'ar'; gas: GasKey }
  | { step: 'qr'; kind: 'equipe'; role: PetTeamRole }
  | { step: 'check'; kind: 'pergunta'; key: string; label: string; title: string; areaId: RiskAreaId | null }
  | { step: 'check'; kind: 'foto' }
  | { step: 'check'; kind: 'conferir' }
  | { step: 'sig'; kind: 'assinar'; signer: GuidedSigner };

export type GuidedSigner = 'emitente' | 'executante' | 'vigia';

const GASES: GasKey[] = ['o2', 'co', 'h2s', 'lel'];

export function guidedPages(
  step: WizardStepId | undefined,
  checklist: ChecklistGroupView[],
  areas: RiskAreaId[] = [],
): GuidedPage[] {
  switch (step) {
    case 'metodo':
      return [{ step, kind: 'onde' }];
    case 'area':
      return [{ step, kind: 'perigo' }];
    case 'atividade':
      return [{ step, kind: 'servico' }, { step, kind: 'horario' }];
    case 'riscos':
      return areas.map((areaId) => ({ step, kind: 'cuidados', areaId }));
    case 'gases':
      return GASES.map((gas) => ({ step, kind: 'ar', gas }));
    case 'qr':
      return (['equipe', 'vigia', 'resgate'] as PetTeamRole[]).map((role) => ({ step, kind: 'equipe', role }));
    case 'check':
      return [
        ...checklist.flatMap((group) =>
          group.items.map(
            (item): GuidedPage => ({
              step: 'check',
              kind: 'pergunta',
              key: item.key,
              label: item.label,
              title: group.title,
              areaId: group.areaId,
            }),
          ),
        ),
        { step, kind: 'foto' },
        { step, kind: 'conferir' },
      ];
    case 'sig': {
      const signers: GuidedSigner[] = areas.includes('confinado')
        ? ['emitente', 'executante', 'vigia']
        : ['emitente', 'executante'];
      return signers.map((signer) => ({ step, kind: 'assinar', signer }));
    }
    default:
      return [];
  }
}

export interface ServiceOption {
  id: string;
  label: string;
  /** Valor de "tipo de intervenção" no registro da PET. */
  tipo: string;
  icon: IconName;
}

export const SERVICE_OPTIONS: ServiceOption[] = [
  { id: 'consertar', label: 'Consertar', tipo: 'Manutenção corretiva', icon: 'wrench' },
  { id: 'revisar', label: 'Revisar para não quebrar', tipo: 'Manutenção preventiva', icon: 'gear' },
  { id: 'limpar', label: 'Limpar', tipo: 'Limpeza técnica', icon: 'broom' },
  { id: 'inspecionar', label: 'Olhar e conferir', tipo: 'Inspeção', icon: 'search' },
  { id: 'montar', label: 'Montar ou fazer obra', tipo: 'Montagem / obra', icon: 'building' },
];

export const AREA_ICON: Record<RiskAreaId, IconName> = {
  confinado: 'tank',
  altura: 'ladder',
  eletrico: 'bolt',
  maquinas: 'gear',
  descarga: 'truck',
  naval: 'anchor',
  plataforma: 'platform',
};

export const SIGNER_QUESTION = {
  emitente: 'Quem libera o serviço, assine.',
  executante: 'Quem responde pelo serviço, assine.',
  vigia: 'Quem fica fora vigiando, assine.',
} as const;

export function roleQuestion(role: PetTeamRole, confined: boolean): string {
  if (role === 'equipe') return confined ? 'Quem vai entrar?' : 'Quem vai fazer o serviço?';
  if (role === 'vigia') return confined ? 'Quem fica fora vigiando?' : 'Alguém vai ficar vigiando?';
  return 'Quem faz o resgate?';
}

/** A pergunta da tela, mostrada em destaque e lida em voz alta. */
export function pageQuestion(page: GuidedPage, confined: boolean): string {
  switch (page.kind) {
    case 'onde':
      return 'Onde vai ser o serviço?';
    case 'perigo':
      return 'Qual é o perigo?';
    case 'servico':
      return 'O que vai ser feito?';
    case 'horario':
      return 'Até que horas vai o serviço?';
    case 'cuidados':
      return `${riskAreaPlain(page.areaId)}: o que pode machucar aqui?`;
    case 'ar':
      return `Meça o ar. ${GAS_LIMITS[page.gas].plain}: que número o medidor mostra?`;
    case 'equipe':
      return roleQuestion(page.role, confined);
    case 'pergunta':
      return PLAIN_CHECKLIST[page.key] ?? page.label;
    case 'foto':
      return 'Tire uma foto da entrada do lugar. Se não der, pode avançar.';
    case 'conferir':
      return 'Confira antes de assinar.';
    case 'assinar':
      return SIGNER_QUESTION[page.signer];
  }
}
