import { DRAFT_TTL_MS, PetDraft, loadDraft, saveDraft } from './pet-draft';

const draft = (savedAt = Date.now()): PetDraft => ({
  savedAt,
  step: 'qr',
  areas: ['confinado'],
  fields: { descricao: 'Limpar', tipo: 'Limpeza técnica', inicio: '', fim: '', local: 'Silo 1', unidade: 'u' },
  team: { equipe: ['1'], vigia: ['2'], resgate: [] },
});

describe('rascunho da PET no aparelho', () => {
  beforeEach(() => localStorage.clear());

  it('é separado por usuário', () => {
    saveDraft('a', draft());
    expect(loadDraft('a')?.fields.local).toBe('Silo 1');
    expect(loadDraft('b')).toBeNull();
  });

  it('expira em 12 horas e é apagado', () => {
    saveDraft('a', draft(Date.now() - DRAFT_TTL_MS));
    expect(loadDraft('a')).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('descarta o que não tem o formato esperado', () => {
    localStorage.setItem('pitantech.pet.draft.a', 'isto não é JSON');
    expect(loadDraft('a')).toBeNull();
    localStorage.setItem(
      'pitantech.pet.draft.a',
      JSON.stringify({ ...draft(), step: 'x', areas: ['confinado', 'inventada'], team: { equipe: [1, '2'] } }),
    );
    const loaded = loadDraft('a');
    expect(loaded?.step).toBe('metodo');
    expect(loaded?.areas).toEqual(['confinado']);
    expect(loaded?.team).toEqual({ equipe: ['2'], vigia: [], resgate: [] });
  });
});
