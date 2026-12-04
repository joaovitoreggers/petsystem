import { APP_SESSION_KEY, SANDBOX_SESSION_KEY, isSandboxActive, isSandboxPath, sessionStorageKey } from './sandbox-flag';

describe('sandbox address', () => {
  it('is only what lives under /sandbox', () => {
    expect(isSandboxPath('/sandbox')).toBe(true);
    expect(isSandboxPath('/sandbox/')).toBe(true);
    expect(isSandboxPath('/sandbox/pet')).toBe(true);
    expect(isSandboxPath('/pet')).toBe(false);
    expect(isSandboxPath('/sandboxed')).toBe(false);
    expect(isSandboxPath('/pet/sandbox')).toBe(false);
  });

  it('cannot be switched on by a query string or by what is stored in the browser', () => {
    window.history.replaceState({}, '', '/pet?sandbox=1');
    sessionStorage.setItem('pet-sandbox.active', '1');
    expect(isSandboxActive()).toBe(false);
    expect(sessionStorageKey()).toBe(APP_SESSION_KEY);
    expect(SANDBOX_SESSION_KEY).not.toBe(APP_SESSION_KEY);
  });
});
