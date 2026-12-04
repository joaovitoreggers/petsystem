import { BadRequestException } from '@nestjs/common';
import { isSafeApiUrl, PublicTokenParam, RegistrationParam, WorkPermitIdParam } from './url-params';

describe('o que chega pela URL', () => {
  it('aceita os endereços que o sistema usa', () => {
    for (const url of [
      '/api/work-permits/PET-2026-0001/photo',
      '/api/team-members/04812/pin/code',
      '/api/team-members/Jo%C3%A3o%2012',
      '/api/users/3f1c2d9a-1111-4222-8333-444455556666',
      '/api/evacuation/public/aB3_-aB3_-aB3_-aB3_-aB3_-aB3_-aB3_-aB3_-aB3',
      '/api/work-permits?',
    ]) {
      expect([url, isSafeApiUrl(url)]).toEqual([url, true]);
    }
  });

  it('recusa injeção, travessia de pastas, HTML, controles e parâmetros de consulta', () => {
    for (const url of [
      "/api/users/1'%20OR%20'1'='1",
      '/api/users/1%3BDROP%20TABLE%20users',
      '/api/users/..%2F..%2Fetc%2Fpasswd',
      '/api/users/%2e%2e',
      '/api/users/%3Cscript%3E',
      '/api/users/abc%00',
      '/api/users/%2527',
      '/api/users/%zz',
      '/api/work-permits?id=1%20OR%201=1',
      `/api/users/${'a'.repeat(3000)}`,
    ]) {
      expect([url, isSafeApiUrl(url)]).toEqual([url, false]);
    }
  });

  it('exige o formato de cada parâmetro', () => {
    expect(WorkPermitIdParam.transform('PET-2026-0001')).toBe('PET-2026-0001');
    expect(() => WorkPermitIdParam.transform('1 OR 1=1')).toThrow(BadRequestException);
    expect(RegistrationParam.transform('04812')).toBe('04812');
    expect(() => RegistrationParam.transform(' x')).toThrow(BadRequestException);
    expect(() => PublicTokenParam.transform('3f1c2d9a-1111-4222-8333-444455556666')).toThrow(BadRequestException);
  });
});
