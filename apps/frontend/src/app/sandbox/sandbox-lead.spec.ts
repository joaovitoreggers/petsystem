import { buildLeadDetailsPayload, EMPTY_LEAD_DETAILS, hasLeadDetails } from './sandbox-lead';

describe('sandbox-lead', () => {
  it('formulário vazio ou só com espaços não conta como preenchido', () => {
    expect(hasLeadDetails(EMPTY_LEAD_DETAILS)).toBe(false);
    expect(hasLeadDetails({ ...EMPTY_LEAD_DETAILS, company: '   ' })).toBe(false);
  });

  it('qualquer campo preenchido conta', () => {
    expect(hasLeadDetails({ ...EMPTY_LEAD_DETAILS, goal: 'controlar PETs' })).toBe(true);
  });

  it('o corpo leva o e-mail e só os campos preenchidos, aparados', () => {
    expect(buildLeadDetailsPayload('a@b.com', { ...EMPTY_LEAD_DETAILS, company: '  Alfa ', segment: 'cooperativa' })).toEqual({
      email: 'a@b.com',
      company: 'Alfa',
      segment: 'cooperativa',
    });
  });
});
