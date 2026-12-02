import { isValidEmail, normalizeEmail } from './sandbox-email';

describe('sandbox-email', () => {
  it('aceita e-mails comerciais e pessoais', () => {
    for (const e of ['ana@empresa.com.br', 'joao.silva@cooperativa.coop.br', 'maria@gmail.com', 'x+tag@outlook.com', ' Ana@Empresa.com ']) {
      expect(isValidEmail(e)).toBe(true);
    }
  });

  it('rejeita e-mails inválidos', () => {
    for (const e of ['', 'ana', 'ana@', '@empresa.com', 'ana@empresa', 'ana empresa@x.com', 'ana@@x.com', '.ana@x.com', 'a..b@x.com', 'ana@x.c']) {
      expect(isValidEmail(e)).toBe(false);
    }
  });

  it('normaliza caixa e espaços', () => {
    expect(normalizeEmail('  Ana@Empresa.COM ')).toBe('ana@empresa.com');
  });
});
