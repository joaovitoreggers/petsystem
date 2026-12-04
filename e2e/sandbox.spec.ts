import { expect, Locator, Page, test } from '@playwright/test';

/**
 * O sandbox tem endereço próprio (`/sandbox`), cumpre as regras do sistema e
 * não alcança o ambiente real.
 */
async function enterSandbox(page: Page, profile = 'Gestor SESMT'): Promise<void> {
  // O aviso de interesse sairia para o servidor de verdade; no teste, não sai.
  await page.route('**/api/leads', (route) => route.fulfill({ status: 202, body: '' }));
  await page.goto('/sandbox');
  await page.getByRole('radio', { name: new RegExp(profile) }).click();
  await page.getByLabel('Seu e-mail').fill('visitante@empresa.com.br');
  await page.getByRole('button', { name: 'Entrar no sandbox' }).click();
  await page.waitForURL('**/sandbox/pet');
  await expect(page.getByRole('region', { name: 'Sandbox' })).toBeVisible();
}

async function signWithOtp(panel: Locator): Promise<void> {
  await panel.getByRole('button', { name: 'Código SMS/WhatsApp' }).click();
  await panel.getByRole('button', { name: 'Enviar código' }).click();
  const message = panel.locator('.sig-panel__devcode');
  await expect(message).toContainText('por ser um sandbox, não é possível enviar SMS ou WhatsApp');
  await expect(message).not.toContainText('Twilio');
  await panel.getByPlaceholder('000000').fill((await message.locator('.mono').innerText()).trim());
  await panel.getByRole('button', { name: 'Confirmar código' }).click();
  await expect(panel.locator('.sig-panel__done')).toBeVisible();
}

test('emite uma PET no sandbox, com o código na tela e sem chamar a API', async ({ page }) => {
  const apiCalls: string[] = [];
  await enterSandbox(page);
  page.on('request', (r) => {
    if (r.url().includes('/api/')) apiCalls.push(r.url());
  });
  const wizard = page.locator('app-pet-wizard');

  await page.getByRole('button', { name: 'Nova permissão de trabalho' }).click();
  await wizard.getByRole('button', { name: /Cadastrar por NR/ }).click();
  await wizard.locator('.area-option', { hasText: 'Espaço confinado' }).locator('input').check();
  await wizard.getByRole('button', { name: 'Avançar' }).click();
  await wizard.locator('textarea').fill('Limpeza (sandbox e2e)');
  const selects = wizard.locator('.atividade__row select');
  await selects.nth(0).selectOption({ index: 1 });
  await selects.nth(1).selectOption({ label: 'Outro lugar (digitar)' });
  await wizard.getByPlaceholder(/caixa d'água/).fill('Poço de teste');
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  await wizard.locator('.hazard__toggle').first().click();
  await wizard.getByRole('button', { name: 'Confirmar que foi feito' }).click();
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  const gauges = wizard.locator('.gauge__input');
  for (const [i, value] of ['20.9', '0', '0', '0'].entries()) await gauges.nth(i).fill(value);
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  const addPerson = async (role: number, name: string) => {
    await wizard.locator('.role-field').nth(role).getByRole('button', { name: /^Adicionar:/ }).click();
    await wizard.getByPlaceholder(/Buscar funcionário/).fill(name);
    await wizard.locator('.employee-search__result').first().click();
    await wizard.getByRole('button', { name: /Adicionar como/ }).click();
  };
  await addPerson(0, 'Anderson');
  await addPerson(1, 'Fernanda');
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  await expect(wizard.locator('.check-item').first()).toBeVisible();
  for (const item of await wizard.locator('.check-item').all()) {
    await item.getByRole('button', { name: 'SIM', exact: true }).click();
  }
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  const panels = wizard.locator('app-pet-signature-panel');
  await signWithOtp(panels.nth(0));
  await signWithOtp(panels.nth(1));
  await signWithOtp(panels.nth(2));
  await wizard.getByRole('button', { name: 'Emitir PET' }).click();
  await expect(page.getByText(/PET-\d{4}-\d{4}/).first()).toBeVisible();

  await page.reload();
  await expect(page.getByRole('region', { name: 'Sandbox' })).toBeVisible();
  expect(apiCalls).toEqual([]);
});

test('o sandbox não alcança o ambiente real, nem o link ou a sessão dele', async ({ page, request }) => {
  // Uma sessão de verdade guardada na aba continua intocada.
  await page.goto('/pet');
  await page.evaluate(() => sessionStorage.setItem('marcador-real', 'x'));
  await page.getByRole('tab', { name: 'E-mail e senha' }).click();
  await page.getByPlaceholder('nome@petsystem.local').fill('gestor@petsystem.local');
  await page.getByPlaceholder('Sua senha').fill('senha123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: 'Agora não' }).click();
  const realSession = await page.evaluate(() => sessionStorage.getItem('pitantech.pet.session'));
  expect(realSession).toBeTruthy();

  await enterSandbox(page);
  const stored = await page.evaluate(() => ({
    real: sessionStorage.getItem('pitantech.pet.session'),
    sandbox: sessionStorage.getItem('pet-sandbox.session'),
  }));
  expect(stored.real).toBe(realSession);

  // O token do sandbox não vale nada no servidor.
  const token = JSON.parse(stored.sandbox!).accessToken as string;
  const headers = { Authorization: `Bearer ${token}` };
  for (const path of ['/api/work-permits', '/api/users', '/api/team-members']) {
    expect((await request.get(path, { headers })).status()).toBe(401);
  }

  // E o próprio navegador barra a chamada, mesmo que um script tente.
  const attempt = await page.evaluate(async () => {
    const real = JSON.parse(sessionStorage.getItem('pitantech.pet.session')!).accessToken;
    return fetch('/api/work-permits', { headers: { Authorization: `Bearer ${real}` } }).then(
      (r) => `respondeu ${r.status}`,
      () => 'bloqueada',
    );
  });
  expect(attempt).toBe('bloqueada');

  // `?sandbox=1` não muda o modo do sistema de verdade.
  await page.goto('/pet?sandbox=1');
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sandbox' })).toHaveCount(0);
});

test('/sandbox/pet sem ter entrado volta para a porta do sandbox', async ({ page }) => {
  await page.goto('/sandbox/pet');
  await expect(page.getByRole('button', { name: 'Entrar no sandbox' })).toBeVisible();
  expect(new URL(page.url()).pathname).toMatch(/^\/sandbox\/?$/);
  await page.getByRole('link', { name: '← Voltar ao site' }).click();
  await page.getByRole('link', { name: 'Testar agora', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Entrar no sandbox' })).toBeVisible();
});

test('PIN, evacuação, troca de perfil e saída funcionam dentro de /sandbox', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (m.text().includes('Content Security Policy')) violations.push(m.text());
  });
  await enterSandbox(page);

  await page.getByRole('button', { name: 'Funcionários' }).first().click();
  await page.getByRole('row').filter({ hasText: 'Anderson Pereira' }).getByRole('button', { name: /PIN/ }).click();
  await page.getByRole('button', { name: 'Enviar por SMS' }).click();
  await expect(page.getByText('por ser um sandbox, não é possível enviar SMS ou WhatsApp')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('button', { name: /Evacua/i }).first().click();
  // O seed sempre tem PET aberta: o seletor de "qual PET" aparece.
  await page.locator('[class*="evac-picker"] input').first().check();
  await page.getByRole('button', { name: 'Confirmar e acionar evacuação' }).click();
  const alert = page.getByRole('alertdialog', { name: 'Evacuação acionada' });
  await expect(alert).toContainText('Por ser um sandbox, não é possível enviar SMS ou WhatsApp');
  const link = (await alert.locator('.evac__link-text').innerText()).trim();
  expect(new URL(link).pathname).toMatch(/^\/sandbox\/status\//);
  await page.goto(link);
  await expect(page.locator('app-pet-evacuation-status')).toContainText(/Evacua/i);

  await page.goto('/sandbox/pet');
  await page.getByRole('region', { name: 'Sandbox' }).locator('select').selectOption('tecnico');
  await page.waitForURL('**/sandbox/pet');
  await expect(page.getByRole('region', { name: 'Sandbox' }).locator('select')).toHaveValue('tecnico');

  await page.getByRole('button', { name: 'Sair do sandbox' }).click();
  await page.locator('app-sandbox-exit-dialog').getByRole('button', { name: 'Sair do sandbox' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  expect(await page.evaluate(() => sessionStorage.getItem('pet-sandbox.session'))).toBeNull();
  expect(violations).toEqual([]);
});
