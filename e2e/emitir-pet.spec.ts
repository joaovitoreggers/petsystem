import { expect, Page, test } from '@playwright/test';

/**
 * Emissão de PET ponta a ponta contra a stack real (assistente → assinaturas
 * eletrônicas → PET emitida e listada). As assinaturas usam o código por
 * SMS/WhatsApp no modo de teste (sem Twilio o back-end devolve o código).
 */
async function loginAs(page: Page, email: string): Promise<void> {
  await page.goto('/pet');
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.getByRole('tab', { name: 'E-mail e senha' }).click();
  await page.getByPlaceholder('nome@petsystem.local').fill(email);
  await page.getByPlaceholder('Sua senha').fill('senha123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: 'Agora não' }).click();
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
}

async function signWithOtp(panel: ReturnType<Page['locator']>): Promise<void> {
  await panel.getByRole('button', { name: 'Código SMS/WhatsApp' }).click();
  await panel.getByRole('button', { name: 'Enviar código' }).click();
  const code = (await panel.locator('.sig-panel__devcode .mono').innerText()).trim();
  await panel.getByPlaceholder('000000').fill(code);
  await panel.getByRole('button', { name: 'Confirmar código' }).click();
  await expect(panel.locator('.sig-panel__done')).toBeVisible();
}

// O seed não cadastra telefone nem PIN: sem eles não há como assinar por SMS
// (emitente) nem por crachá+PIN (executante). Prepara pela API, como o gestor.
const EXECUTOR_PIN = '4821';
test.beforeAll(async ({ request }) => {
  const login = await request.post('/api/auth/login', {
    data: { email: 'gestor@petsystem.local', password: 'senha123' },
  });
  const headers = { Authorization: `Bearer ${(await login.json()).accessToken}` };
  const users: { id: string; email: string }[] = await (await request.get('/api/users', { headers })).json();
  const gestor = users.find((u) => u.email === 'gestor@petsystem.local');
  expect(gestor).toBeTruthy();
  const phone = await request.patch(`/api/users/${gestor!.id}`, { headers, data: { phone: '+5545999990001' } });
  expect(phone.ok()).toBeTruthy();
  for (const registration of ['04812', '05221']) {
    const pin = await request.patch(`/api/team-members/${registration}/pin`, { headers, data: { pin: EXECUTOR_PIN, reason: 'Preparação do teste automatizado' } });
    expect(pin.ok()).toBeTruthy();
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
  // As datas do seed são fixas e vencem com o tempo; sem documento em dia
  // ninguém entra na PET.
  for (const registration of ['04812', '05221']) {
    const documents = { ASO: '2999-01-01', 'NR-33': '2999-01-01' };
    const updated = await request.patch(`/api/team-members/${registration}`, { headers, data: { documents } });
    expect(updated.ok()).toBeTruthy();
  }
});

// Perigos e cuidados: marca o primeiro de cada área e confirma a medida.
async function confirmHazards(wizard: ReturnType<Page['locator']>): Promise<void> {
  // all() não espera: sem isto, uma etapa ainda não desenhada passa em branco.
  await expect(wizard.locator('.hazards').first()).toBeVisible();
  for (const area of await wizard.locator('.hazards').all()) {
    await area.locator('.hazard__toggle').first().click();
    await area.getByRole('button', { name: 'Confirmar que foi feito' }).click();
  }
}

async function signWithPin(panel: ReturnType<Page['locator']>): Promise<void> {
  await panel.getByRole('button', { name: 'Crachá + PIN' }).click();
  await panel.locator('input[type=password]').fill(EXECUTOR_PIN);
  await panel.getByRole('button', { name: 'Confirmar PIN' }).click();
  await expect(panel.locator('.sig-panel__done')).toBeVisible();
}

// PNG 1x1 válido: o assistente o reduz para JPEG antes de guardar.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('emite uma PET completa pelo assistente e ela aparece em campo', async ({ page, browser }) => {
  await loginAs(page, 'gestor@petsystem.local');
  const wizard = page.locator('app-pet-wizard');

  await page.getByRole('button', { name: 'Nova permissão de trabalho' }).click();
  await wizard.getByRole('button', { name: /Cadastrar por lugar de risco/ }).click();
  await wizard.getByRole('button', { name: /Silo de soja 09/ }).click();

  // Atividade e local: sem os campos o botão fica travado.
  await expect(wizard.getByRole('button', { name: 'Avançar' })).toBeDisabled();
  await wizard.locator('textarea').fill('Limpeza interna do silo (e2e)');
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  // Perigos e cuidados: sem confirmar nenhum não avança.
  await expect(wizard.getByRole('button', { name: 'Avançar' })).toBeDisabled();
  await confirmHazards(wizard);
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  // Medição atmosférica: fora do limite bloqueia, dentro libera.
  const gauges = wizard.locator('.gauge__input');
  await gauges.nth(0).fill('20.9');
  await gauges.nth(1).fill('0');
  await gauges.nth(2).fill('0');
  await gauges.nth(3).fill('0');
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  // Equipe: quem não tem NR-33 não entra em espaço confinado.
  await wizard.locator('.role-field').first().getByRole('button', { name: /^Adicionar:/ }).click();
  await wizard.getByPlaceholder(/Buscar funcionário/).fill('Diego');
  await wizard.locator('.employee-search__result').first().click();
  await expect(wizard.getByText('NÃO PODE ENTRAR')).toBeVisible();
  await expect(wizard.getByRole('button', { name: /Adicionar como/ })).toBeDisabled();
  await wizard.getByPlaceholder(/Buscar funcionário/).fill('Jonas');
  await wizard.locator('.employee-search__result').first().click();
  await wizard.getByRole('button', { name: /Adicionar como/ }).click();
  // Espaço confinado: sem vigia (NR-33) o assistente não deixa avançar.
  await expect(wizard.getByRole('button', { name: 'Avançar' })).toBeDisabled();
  await wizard.locator('.role-field').nth(1).getByRole('button', { name: /^Adicionar:/ }).click();
  await wizard.getByPlaceholder(/Buscar funcionário/).fill('Marcos');
  await wizard.locator('.employee-search__result').first().click();
  await wizard.getByRole('button', { name: /Adicionar como/ }).click();
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  // Checklist: tudo SIM.
  // Arquivo que não é imagem é recusado com aviso; uma foto de verdade entra.
  await wizard
    .locator('input[type=file]')
    .setInputFiles({ name: 'doc.txt', mimeType: 'text/plain', buffer: Buffer.from('não sou imagem') });
  await expect(wizard.getByRole('alert')).toContainText('não é uma imagem');
  await wizard.locator('input[type=file]').setInputFiles({ name: 'silo.png', mimeType: 'image/png', buffer: PNG_1X1 });
  await expect(wizard.locator('.photo__preview img')).toBeVisible();
  await expect(wizard.locator('.check-item').first()).toBeVisible();
  // "NA" só existe nos itens "quando aplicável".
  await expect(wizard.locator('.check-item').first().getByRole('button', { name: 'NÃO SE APLICA', exact: true })).toHaveCount(0);
  for (const sim of await wizard.locator('.check-item').all()) {
    await sim.getByRole('button', { name: 'SIM', exact: true }).click();
  }
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  // Assinaturas.
  const panels = wizard.locator('app-pet-signature-panel');
  await signWithOtp(panels.nth(0));
  await signWithPin(panels.nth(1));
  // Em espaço confinado o vigia também assina.
  await expect(wizard.getByRole('button', { name: 'Emitir PET' })).toBeDisabled();
  await signWithPin(panels.nth(2));
  await wizard.getByRole('button', { name: 'Emitir PET' }).click();

  await expect(page.getByText(/PET-\d{4}-\d{4}/).first()).toBeVisible();
  // Detalhe da PET recém-emitida: guardou o que foi preenchido.
  await page.getByRole('button', { name: 'Abrir PET' }).click();
  const detail = page.locator('app-pet-technician');
  await expect(detail.getByText('Limpeza interna do silo (e2e)').first()).toBeVisible();
  await expect(detail.getByText(/Válida até \d{2}\/\d{2}/).first()).toBeVisible();
  await expect(detail.getByText('Jonas R. Kirchner').first()).toBeVisible();
  await expect(detail.getByText('Marcos D. Wolff').first()).toBeVisible();
  await expect(detail.getByText(/O₂ 20\.9% · CO 0 ppm/).first()).toBeVisible();
  // Foto do local: enviada depois da emissão e buscada com o token da sessão.
  const photo = detail.locator('app-pet-site-photo img').first();
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

  // Tela do vigia: abre sem login pelo link do QR e some com um link novo.
  const openLink = async () => {
    await detail.getByRole('button', { name: 'Tela do vigia (QR)' }).click();
    const url = await detail.locator('.watch-link__url').getAttribute('href');
    await detail.getByRole('button', { name: 'Fechar', exact: true }).click();
    return url!;
  };
  const first = await openLink();
  const visitor = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
  await visitor.goto(first);
  await expect(visitor.getByRole('heading', { name: 'Permissão em vigor' })).toBeVisible();
  await expect(visitor.getByText('Marcos D. Wolff')).toBeVisible();
  await expect(visitor.getByText('05221')).toHaveCount(0);
  // Alarme em dois toques; sem Twilio no teste, a tela manda avisar por rádio.
  await visitor.getByRole('button', { name: 'ALARME', exact: true }).click();
  await visitor.getByRole('button', { name: 'Não', exact: true }).click();
  await visitor.getByRole('button', { name: 'ALARME', exact: true }).click();
  await visitor.getByRole('button', { name: 'SIM, ACIONAR' }).click();
  await expect(visitor.getByRole('heading', { name: 'ALARME ACIONADO. Todos devem sair.' })).toBeVisible();
  await expect(visitor.getByText('Nenhuma mensagem saiu para a brigada.')).toBeVisible();
  await expect(visitor.getByRole('button', { name: 'ENVIAR O ALARME DE NOVO' })).toBeVisible();
  await openLink();
  await visitor.reload();
  await expect(visitor.getByRole('heading', { name: 'Este link não vale mais' })).toBeVisible();
  await visitor.context().close();

  // Encerrar com o alarme aberto: avisa e só libera depois da confirmação.
  await detail.getByRole('button', { name: 'Encerrar PET' }).click();
  const dialog = detail.locator('.dialog');
  await expect(dialog.getByRole('alert')).toContainText('o alarme desta PET está aberto');
  await dialog.locator('textarea').fill('Retirada concluída (e2e)');
  await signWithOtp(dialog.locator('app-pet-signature-panel'));
  const confirm = dialog.getByRole('button', { name: 'Confirmar encerramento' });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await confirm.click();
  await expect(dialog).toHaveCount(0);
});

test('atmosfera fora do limite bloqueia a emissão até uma nova leitura segura', async ({ page }) => {
  await loginAs(page, 'gestor@petsystem.local');
  const wizard = page.locator('app-pet-wizard');

  await page.getByRole('button', { name: 'Nova permissão de trabalho' }).click();
  await wizard.getByRole('button', { name: /Cadastrar por lugar de risco/ }).click();
  await wizard.getByRole('button', { name: /Silo de soja 09/ }).click();
  await wizard.locator('textarea').fill('Inspeção (e2e)');
  await wizard.getByRole('button', { name: 'Avançar' }).click();
  await confirmHazards(wizard);
  await wizard.getByRole('button', { name: 'Avançar' }).click();

  const gauges = wizard.locator('.gauge__input');
  await gauges.nth(0).fill('17');
  await gauges.nth(1).fill('0');
  await gauges.nth(2).fill('0');
  await gauges.nth(3).fill('0');
  await expect(wizard.getByText('PARE. Não entre. O ar está perigoso')).toBeVisible();
  await expect(wizard.getByRole('button', { name: 'Avançar' })).toBeDisabled();

  await gauges.nth(0).fill('20.9');
  await expect(wizard.getByRole('button', { name: 'Avançar' })).toBeEnabled();
});

test('local fora do cadastro pode ser digitado na própria PET', async ({ page }) => {
  await loginAs(page, 'gestor@petsystem.local');
  const wizard = page.locator('app-pet-wizard');

  await page.getByRole('button', { name: 'Nova permissão de trabalho' }).click();
  await wizard.getByRole('button', { name: /Cadastrar por NR/ }).click();
  await wizard.locator('.area-option input').first().check();
  await wizard.getByRole('button', { name: 'Avançar' }).click();
  await wizard.locator('textarea').fill('Limpeza (e2e)');
  const selects = wizard.locator('.atividade__row select');
  await selects.nth(0).selectOption({ index: 1 });
  await selects.nth(1).selectOption({ label: 'Outro lugar (digitar)' });
  await expect(wizard.getByRole('button', { name: 'Avançar' })).toBeDisabled();
  await wizard.getByPlaceholder(/caixa d'água/).fill('Poço atrás da oficina');
  await expect(wizard.getByRole('button', { name: 'Avançar' })).toBeEnabled();
});
