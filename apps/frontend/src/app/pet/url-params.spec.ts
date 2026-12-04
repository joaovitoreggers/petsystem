import { readFileSync } from 'fs';
import { join } from 'path';
import { PUBLIC_TOKEN_FORMAT, REGISTRATION_FORMAT, segment } from './url-params';

describe('url params', () => {
  it('keeps a value inside its own path segment', () => {
    expect(segment('../users?x=1#y')).toBe('..%2Fusers%3Fx%3D1%23y');
  });

  it('matches the formats the API enforces', () => {
    const backend = readFileSync(join(__dirname, '../../../../backend/src/app/common/url-params.ts'), 'utf8');
    expect(backend).toContain(`REGISTRATION_FORMAT = ${REGISTRATION_FORMAT};`);
    expect(backend).toContain(`PUBLIC_TOKEN_FORMAT = ${PUBLIC_TOKEN_FORMAT};`);
  });
});
