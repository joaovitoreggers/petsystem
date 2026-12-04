import { AuthTokenService } from '../pet/services/auth-token.service';
import { SANDBOX_SESSION_KEY } from './sandbox-flag';
import { SandboxService } from './sandbox.service';

describe('sessão do sandbox', () => {
  const stored = () => JSON.parse(sessionStorage.getItem(SANDBOX_SESSION_KEY) as string);

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('sem ter entrado, não há sessão para retomar', () => {
    expect(new SandboxService(new AuthTokenService()).resumeSession()).toBe(false);
  });

  it('com os dados gerados de novo, reabre a mesma conta com PETs à vista', () => {
    new SandboxService(new AuthTokenService()).enter('gestor');
    const before = stored();
    localStorage.clear();

    const token = new AuthTokenService();
    const service = new SandboxService(token);
    expect(service.resumeSession()).toBe(true);

    const after = stored();
    expect(after.user.email).toBe(before.user.email);
    expect(after.user.id).not.toBe(before.user.id);
    token.setToken(after.accessToken);
    const permits = service.getBackend().handle('GET', '/work-permits', {}).body as unknown[];
    expect(permits.length).toBeGreaterThan(0);
  });
});
