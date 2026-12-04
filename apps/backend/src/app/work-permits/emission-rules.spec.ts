import { CHECKLISTS, DOCUMENT_TYPES, EPI_CHECKLIST, RISK_AREAS } from '../../../../frontend/src/app/pet/pet-mock-data';
import {
  AREA_TRAINING,
  CHECKLIST_GROUP_SIZES,
  computeValidUntil,
  documentProblems,
  NOT_APPLICABLE_KEYS,
} from './emission-rules';

// 04/12/2026 10:00 em São Paulo.
const NOW = new Date('2026-12-04T13:00:00.000Z');

describe('regras de emissão', () => {
  it('acompanha o checklist, as áreas e os documentos da tela', () => {
    expect(CHECKLIST_GROUP_SIZES.epi).toEqual([EPI_CHECKLIST.items.length]);
    for (const area of RISK_AREAS) {
      expect(CHECKLIST_GROUP_SIZES[area.id]).toEqual(CHECKLISTS[area.id].map((g) => g.items.length));
      expect(AREA_TRAINING[area.id]).toBe(area.nr);
      expect(DOCUMENT_TYPES.map((d) => d.code)).toContain(area.nr);
    }
  });

  it('só aceita N/A em itens cujo texto diz "quando aplicável"', () => {
    const applicable = Object.entries(CHECKLISTS).flatMap(([area, groups]) =>
      groups.flatMap((group, g) =>
        group.items.flatMap((label, i) => (label.includes('quando aplicável') ? [`${area}:${g}:${i}`] : [])),
      ),
    );
    expect([...NOT_APPLICABLE_KEYS].sort()).toEqual(applicable.sort());
  });

  it('exige ASO e o treinamento de cada área; o que vence hoje vale', () => {
    expect(documentProblems({ ASO: '2026-12-04', 'NR-33': '2026-12-03' }, ['confinado', 'altura'], NOW)).toEqual([
      'NR-33 vencido',
      'NR-35 não cadastrado',
    ]);
    expect(documentProblems({ ASO: '2026-12-04', 'NR-33': '2027-01-01' }, ['confinado'], NOW)).toEqual([]);
  });

  it('calcula a validade pelo término previsto, até 12 horas', () => {
    expect(computeValidUntil(undefined, NOW)?.toISOString()).toBe('2026-12-04T21:00:00.000Z');
    expect(computeValidUntil('17:30', NOW)?.toISOString()).toBe('2026-12-04T20:30:00.000Z');
    expect(computeValidUntil('22:00', NOW)?.toISOString()).toBe('2026-12-05T01:00:00.000Z');
    expect(computeValidUntil('22:01', NOW)).toBeNull();
    expect(computeValidUntil('10:00', NOW)).toBeNull();
    expect(computeValidUntil('09:00', NOW)).toBeNull();
  });
});
