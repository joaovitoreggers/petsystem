import { readFileSync } from 'fs';
import { join } from 'path';
import { HAZARD_CATALOG, HAZARD_ICON, areaHazardProblem, confirmedHazards, customHazardId } from './hazards';

describe('perigos e medidas de controle', () => {
  it('tem o mesmo texto do back-end, que confere o catálogo', () => {
    // Lido como texto: importar o projeto do back-end criaria um ciclo no Nx.
    const backend = readFileSync(join(__dirname, '../../../../backend/src/app/work-permits/hazards.ts'), 'utf8');
    const block = (text: string) => text.slice(text.indexOf('  confinado: ['), text.indexOf('\n};'));
    const front = readFileSync(join(__dirname, 'hazards.ts'), 'utf8');

    expect(block(front)).toBe(block(backend.slice(backend.indexOf('export const HAZARD_CATALOG'))));
    expect(Object.keys(HAZARD_CATALOG)).toHaveLength(7);
  });

  it('tem um desenho para cada perigo', () => {
    const ids = Object.values(HAZARD_CATALOG).flatMap((list) => list.map((h) => h.id));
    expect(Object.keys(HAZARD_ICON).sort()).toEqual(ids.sort());
  });

  it('só leva para a PET o que teve a medida confirmada', () => {
    const marks = {
      'altura:queda': { confirmed: true, hazard: '', control: '' },
      'altura:objeto': { confirmed: false, hazard: '', control: '' },
      [customHazardId('altura')]: { confirmed: true, hazard: ' Abelhas ', control: 'Retirar antes' },
    };

    expect(confirmedHazards(['altura'], marks).map((h) => h.hazard)).toEqual(['Queda de pessoa', 'Abelhas']);
    expect(confirmedHazards(['confinado'], marks)).toEqual([]);
    expect(areaHazardProblem('altura', marks)).toContain('Confirme');
    expect(areaHazardProblem('confinado', marks)).toContain('Marque');
  });
});
