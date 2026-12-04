import { expect, Page, test } from '@playwright/test';

/**
 * Modo guiado contra a stack real: uma pergunta por tela, as mesmas travas e o
 * rascunho que sobrevive ao recarregamento.
 */
async function loginAs(page: Page, email: string): Promise<void> {
  await page.goto('/pet');
  await page.evaluate(() => {
    sessionStorage.clear();
    localStorage.clear();
  });
  await page.reload();
  await page.getByRole('tab', { name: 'E-mail e senha' }).click();
  await page.getByPlaceholder('nome@petsystem.local').fill(email);
  await page.getByPlaceholder('Sua senha').fill('senha123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: 'Agora não' }).click();
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
}

test.use({ viewport: { width: 375, height: 812 } });

test.beforeAll(async ({ request }) => {
  const login = await request.post('/api/auth/login', {
    data: { email: 'gestor@petsystem.local', password: 'senha123' },
  });
  const headers = { Authorization: `Bearer ${(await login.json()).accessToken}` };
  for (const registration of ['04812', '05221']) {
    const documents = { ASO: '2999-01-01', 'NR-33': '2999-01-01' };
    const updated = await request.patch(`/api/team-members/${registration}`, { headers, data: { documents } });
    expect(updated.ok()).toBeTruthy();
  }
  // Quem libera espaço confinado precisa estar ligado a um cadastro com a
  // capacitação de supervisor em dia.
  const supervisor = await request.patch('/api/team-members/02988', {
    headers,
    data: { documents: { ASO: '2999-01-01', 'NR-33': '2999-01-01', 'NR-33 Supervisor': '2999-01-01' } },
  });
  expect(supervisor.ok()).toBeTruthy();
  const accounts: { id: string; email: string }[] = await (await request.get('/api/users', { headers })).json();
  const linked = await request.patch(`/api/users/${accounts.find((u) => u.email === 'gestor@petsystem.local')!.id}`, {
    headers,
    data: { teamMemberRegistration: '02988' },
  });
  expect(linked.ok()).toBeTruthy();
});

test('modo guiado: uma pergunta por tela, trava no ar perigoso e retoma o rascunho', async ({ page }) => {
  await loginAs(page, 'gestor@petsystem.local');
  const wizard = page.locator('app-pet-wizard');
  const next = wizard.locator('.wizard__footer-btn--primary');
  const question = wizard.locator('.guided__question');

  await page.getByRole('button', { name: 'Nova permissão de trabalho' }).click();
  await wizard.getByRole('button', { name: 'Modo guiado' }).click();
  await expect(question).toHaveText('Onde vai ser o serviço?');
  await wizard.getByRole('button', { name: /Silo de soja 09/ }).click();

  await expect(question).toHaveText('Qual é o perigo?');
  await expect(wizard.locator('.guided-card[aria-pressed="true"]').first()).toBeVisible();
  await next.click();

  await expect(question).toHaveText('O que vai ser feito?');
  await expect(next).toBeDisabled();
  await wizard.getByRole('button', { name: 'Limpar', exact: true }).click();
  await next.click();
  await wizard.getByRole('button', { name: '4 horas' }).click();
  await next.click();

  // Perigos: nada vem marcado; só avança com a medida confirmada.
  const hazards = async () => {
    await expect(question).toContainText('o que pode machucar');
    await expect(next).toBeDisabled();
    await wizard.locator('.hazard__toggle').first().click();
    await wizard.getByRole('button', { name: 'Confirmar que foi feito' }).click();
    await next.click();
  };
  await hazards();

  // Um gás por tela; valor fora do limite mostra o PARE e trava.
  const gas = wizard.locator('.guided__gas input');
  await expect(question).toContainText('Oxigênio');
  await gas.fill('17');
  await expect(wizard.getByRole('alert')).toContainText('PARE');
  await expect(next).toBeDisabled();
  for (const value of ['20.9', '0', '0', '0']) {
    await gas.fill(value);
    await next.click();
  }

  // Equipe: uma função por tela.
  const add = async (name: string) => {
    await wizard.getByRole('button', { name: /^Adicionar:/ }).click();
    await wizard.getByPlaceholder(/Buscar funcionário/).fill(name);
    await wizard.locator('.employee-search__result').first().click();
    await wizard.getByRole('button', { name: /Adicionar como/ }).click();
  };
  await expect(question).toHaveText('Quem vai entrar?');
  await expect(next).toBeDisabled();
  await add('Jonas');
  await next.click();
  await expect(question).toHaveText('Quem fica fora vigiando?');
  await expect(next).toBeDisabled();
  await add('Marcos');
  await next.click();
  await expect(question).toHaveText('Quem faz o resgate?');
  await next.click();

  // Perguntas: nada vem respondido; NÃO trava.
  await expect(wizard.locator('.guided__progress')).toContainText('pergunta 1 de');
  await expect(wizard.locator('.guided-answer[aria-pressed="true"]')).toHaveCount(0);
  await expect(next).toBeDisabled();
  await wizard.getByRole('button', { name: 'NÃO', exact: true }).click();
  await expect(wizard.getByRole('alert')).toContainText('Não comece');
  await expect(next).toBeDisabled();

  // Recarregar não apaga o preenchimento; ar e respostas são feitos de novo.
  await page.reload();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await hazards();
  await expect(question).toContainText('Oxigênio');
  await expect(gas).toHaveValue('');
  for (const value of ['20.9', '0', '0', '0']) {
    await gas.fill(value);
    await next.click();
  }
  await expect(wizard.getByText('Jonas R. Kirchner')).toBeVisible();
  await next.click();
  await next.click();
  await next.click();

  await expect(wizard.locator('.guided__progress')).toContainText('pergunta 1 de');
  const progress = await wizard.locator('.guided__progress').innerText();
  const total = Number(progress.match(/de (\d+)/)![1]);
  for (let i = 1; i <= total; i++) {
    await expect(wizard.locator('.guided__progress')).toContainText(`pergunta ${i} de`);
    await wizard.getByRole('button', { name: 'SIM', exact: true }).click();
    await next.click();
  }
  await expect(question).toContainText('foto');
  await next.click();
  await expect(question).toHaveText('Confira antes de assinar.');
  await expect(wizard.locator('.guided__summary')).toContainText('Silo de soja 09');
  await next.click();

  // Assinaturas: uma pessoa por vez.
  await expect(question).toHaveText('Quem libera o serviço, assine.');
  await expect(wizard.locator('[data-sig="emitente"]')).toBeVisible();
  await expect(wizard.locator('[data-sig="executante"]')).toBeHidden();
  await expect(wizard.locator('[data-sig="vigia"]')).toBeHidden();
  await expect(next).toBeDisabled();

  // Nada passa da largura do celular.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Apagar o rascunho tira o aviso da tela inicial.
  await page.reload();
  await page.getByRole('button', { name: 'Apagar' }).click();
  await expect(page.getByText('Você começou uma permissão')).toHaveCount(0);
});
