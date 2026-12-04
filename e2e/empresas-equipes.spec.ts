import { expect, Page, test } from '@playwright/test';

const PASSWORD = 'senha123';

async function loginAs(page: Page, email: string): Promise<void> {
  await page.goto('/pet');
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.getByRole('tab', { name: 'E-mail e senha' }).click();
  await page.getByPlaceholder('nome@petsystem.local').fill(email);
  await page.getByPlaceholder('Sua senha').fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: 'Agora não' }).click();
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
}

function navButton(page: Page, label: string) {
  return page.getByRole('button', { name: label, exact: true }).first();
}

test.describe('Empresas e equipes dos funcionários', () => {
  test('cadastra empresa e equipe, vincula um funcionário e limpa tudo', async ({ page }) => {
    const stamp = Date.now();
    const companyName = `Empresa E2E ${stamp}`;
    const teamName = `Equipe E2E ${stamp}`;
    const registration = `E2E-${stamp}`;

    await loginAs(page, 'gestor@petsystem.local');

    // Empresa (terceira)
    await navButton(page, 'Empresas').click();
    await page.getByRole('button', { name: 'Cadastrar empresa' }).first().click();
    const companyDialog = page.locator('.dialog');
    await companyDialog.getByPlaceholder('ex. Alfa, Beta').fill(companyName);
    await companyDialog.getByLabel('Empresa terceira').check();
    await companyDialog.getByRole('button', { name: 'Cadastrar empresa' }).click();
    await expect(page.locator('tr', { hasText: companyName })).toContainText('Terceira');

    // Nome repetido é recusado com a mensagem do servidor.
    await page.getByRole('button', { name: 'Cadastrar empresa' }).first().click();
    await page.locator('.dialog').getByPlaceholder('ex. Alfa, Beta').fill(companyName.toUpperCase());
    await page.locator('.dialog').getByRole('button', { name: 'Cadastrar empresa' }).click();
    await expect(page.locator('.dialog')).toContainText('Já existe uma empresa com esse nome');
    await page.locator('.dialog').getByRole('button', { name: 'Cancelar' }).click();

    // Equipe da empresa
    await navButton(page, 'Equipes').click();
    await page.getByRole('button', { name: 'Cadastrar equipe' }).first().click();
    const teamDialog = page.locator('.dialog');
    await teamDialog.locator('select').selectOption({ label: companyName });
    await teamDialog.getByPlaceholder('ex. Manutenção, Terceirizados').fill(teamName);
    await teamDialog.getByRole('button', { name: 'Cadastrar equipe' }).click();
    await expect(page.locator('tr', { hasText: teamName })).toContainText(companyName);

    // Funcionário vinculado à empresa e à equipe
    await navButton(page, 'Funcionários').click();
    await page.getByRole('button', { name: 'Cadastrar funcionário' }).first().click();
    const memberDialog = page.locator('.dialog');
    await memberDialog.getByPlaceholder('ex. Marina T. Baldissera').fill('Funcionário E2E');
    await memberDialog.getByPlaceholder('05xxx').fill(registration);
    await memberDialog.getByPlaceholder('ex. Mecânica industrial').fill('Mecânico');
    await memberDialog.locator('#func-empresa').selectOption({ label: companyName });
    await memberDialog.locator('#func-equipe').selectOption({ label: teamName });
    await expect(memberDialog).toContainText('Terceiro');
    await memberDialog.locator('input[type="date"]').first().fill('2030-01-01');
    await memberDialog.getByRole('button', { name: /Cadastrar e gerar QR/ }).click();
    await expect(page.locator('tr', { hasText: registration })).toContainText(`${companyName} · ${teamName}`);

    // Empresa com equipe/funcionário não pode ser excluída.
    await navButton(page, 'Empresas').click();
    await page.locator('tr', { hasText: companyName }).getByTitle('Excluir empresa').click();
    await page.locator('.dialog').getByRole('button', { name: 'Excluir definitivamente' }).click();
    await expect(page.locator('.dialog')).toContainText('ainda tem');
    await page.locator('.dialog').getByRole('button', { name: 'Cancelar' }).click();

    // Limpeza: funcionário → equipe → empresa.
    await navButton(page, 'Funcionários').click();
    await page.locator('tr', { hasText: registration }).getByTitle('Excluir funcionário').click();
    await page.locator('.dialog').getByRole('button', { name: /Excluir/ }).last().click();
    await expect(page.locator('tr', { hasText: registration })).toHaveCount(0);

    await navButton(page, 'Equipes').click();
    await page.locator('tr', { hasText: teamName }).getByTitle('Excluir equipe').click();
    await page.locator('.dialog').getByRole('button', { name: 'Excluir definitivamente' }).click();
    await expect(page.locator('tr', { hasText: teamName })).toHaveCount(0);

    await navButton(page, 'Empresas').click();
    await page.locator('tr', { hasText: companyName }).getByTitle('Excluir empresa').click();
    await page.locator('.dialog').getByRole('button', { name: 'Excluir definitivamente' }).click();
    await expect(page.locator('tr', { hasText: companyName })).toHaveCount(0);
  });
});
