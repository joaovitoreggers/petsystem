import { expect, Page, test } from '@playwright/test';

const PASSWORD = 'senha123';

/**
 * E2E contra a stack real: front-end Angular servido pelo nginx do
 * docker compose, batendo no back-end/Postgres reais (ver playwright.config.ts
 * e e2e.sh). Login por e-mail/senha usa as contas semeadas por
 * `npm run backend:seed` — se o banco não tiver sido semeado, estes testes
 * falham no login.
 */
async function loginAs(page: Page, email: string): Promise<void> {
  await page.goto('/pet');
  // A sessão sobrevive ao reload (sessionStorage da aba): descarta a anterior
  // para trocar de usuário no mesmo teste e recarrega até a tela de login.
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.getByRole('tab', { name: 'E-mail e senha' }).click();
  await page.getByPlaceholder('nome@petsystem.local').fill(email);
  await page.getByPlaceholder('Sua senha').fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  // Todo primeiro login por senha num aparelho novo (sem passkey cadastrada
  // ainda, como é o caso de todo contexto novo do Playwright) oferece
  // habilitar a biometria nativa antes de seguir — ver
  // e2e/biometria-nativa.spec.ts. Este arquivo não testa esse fluxo, então
  // só dispensa o convite pra continuar como antes.
  await page.getByRole('button', { name: 'Agora não' }).click();
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
}

// Sidebar (desktop) e navegação inferior (mobile) renderizam os mesmos
// itens simultaneamente no DOM — `.first()` sempre pega a versão visível
// no viewport desktop usado por este projeto do Playwright.
function navButton(page: Page, label: string) {
  return page.getByRole('button', { name: label }).first();
}

test.describe('Navegação por papel', () => {
  test('gestor sees Usuários but not Empresas', async ({ page }) => {
    await loginAs(page, 'gestor@petsystem.local');

    await expect(navButton(page, 'Usuários')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Empresas' })).toHaveCount(0);
  });

  test('platform-admin sees both Usuários and Empresas', async ({ page }) => {
    await loginAs(page, 'platform-admin@petsystem.local');

    await expect(navButton(page, 'Usuários')).toBeVisible();
    await expect(navButton(page, 'Empresas')).toBeVisible();
  });

  test('a plain técnico session sees neither Usuários nor Empresas', async ({ page }) => {
    await loginAs(page, 'porteiro@petsystem.local');

    await expect(page.getByRole('button', { name: 'Usuários' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Empresas' })).toHaveCount(0);
  });
});

test.describe('Empresas — grupos e filiais (platform-admin)', () => {
  test('creates a company group and a branch inside it', async ({ page }) => {
    const suffix = Date.now();
    const groupName = `E2E Group ${suffix}`;
    const branchName = `E2E Branch ${suffix}`;

    await loginAs(page, 'platform-admin@petsystem.local');
    await navButton(page, 'Empresas').click();

    await page.getByPlaceholder('Nome do novo grupo').fill(groupName);
    await page.getByRole('button', { name: 'Criar grupo' }).click();
    await expect(page.getByRole('button', { name: groupName })).toBeVisible();

    // A criação já seleciona o novo grupo — cria a filial nele direto.
    await page.getByPlaceholder('Nome da nova filial').fill(branchName);
    await page.getByRole('button', { name: 'Criar filial' }).click();
    await expect(page.getByText(branchName, { exact: true })).toBeVisible();
  });

  test('renames a group and a branch, then deletes both once empty', async ({ page }) => {
    const suffix = Date.now();
    const groupName = `E2E Rename Group ${suffix}`;
    const renamedGroupName = `${groupName} (renomeado)`;
    const branchName = `E2E Rename Branch ${suffix}`;
    const renamedBranchName = `${branchName} (renomeada)`;

    await loginAs(page, 'platform-admin@petsystem.local');
    await navButton(page, 'Empresas').click();

    await page.getByPlaceholder('Nome do novo grupo').fill(groupName);
    await page.getByRole('button', { name: 'Criar grupo' }).click();
    const groupRow = page.locator('.companies__list-row', { hasText: groupName });
    await expect(groupRow).toBeVisible();

    await page.getByPlaceholder('Nome da nova filial').fill(branchName);
    await page.getByRole('button', { name: 'Criar filial' }).click();
    const branchRow = page.locator('.companies__branch', { hasText: branchName });
    await expect(branchRow).toBeVisible();

    // Renomeia o grupo.
    await groupRow.getByTitle('Renomear grupo').click();
    const renameDialog = page.locator('.dialog');
    await renameDialog.locator('input').fill(renamedGroupName);
    await renameDialog.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.locator('.companies__list-row', { hasText: renamedGroupName })).toBeVisible();

    // Renomeia a filial.
    await branchRow.getByTitle('Renomear filial').click();
    await renameDialog.locator('input').fill(renamedBranchName);
    await renameDialog.getByRole('button', { name: 'Salvar' }).click();
    const renamedBranchRow = page.locator('.companies__branch', { hasText: renamedBranchName });
    await expect(renamedBranchRow).toBeVisible();

    // Exclui a filial (vazia, sem nada vinculado) e depois o grupo.
    await renamedBranchRow.getByTitle('Excluir filial').click();
    await page.getByRole('button', { name: 'Excluir definitivamente' }).click();
    await expect(renamedBranchRow).toHaveCount(0);

    const renamedGroupRow = page.locator('.companies__list-row', { hasText: renamedGroupName });
    await renamedGroupRow.getByTitle('Excluir grupo').click();
    await page.getByRole('button', { name: 'Excluir definitivamente' }).click();
    await expect(renamedGroupRow).toHaveCount(0);
  });
});

test.describe('Usuários — tenant no cadastro (platform-admin)', () => {
  test('creates a user scoped to a group/branch, then clears the branch on edit', async ({ page }) => {
    const suffix = Date.now();
    const userEmail = `e2e-user-${suffix}@petsystem.local`;

    await loginAs(page, 'platform-admin@petsystem.local');
    await navButton(page, 'Usuários').click();
    await page.getByRole('button', { name: 'Cadastrar usuário' }).click();

    const dialog = page.locator('.dialog');
    await dialog.getByPlaceholder('ex. Bárbara M. Garlini').fill('E2E Test User');
    await dialog.getByPlaceholder('nome@petsystem.local').fill(userEmail);
    await dialog.getByPlaceholder('mínimo 6 caracteres').fill('senha123');
    // Selects na ordem em que aparecem no formulário: Papel, Grupo, Filial.
    await dialog.locator('select').nth(1).selectOption({ label: 'Lar Cooperativa Agroindustrial' });
    await dialog.locator('select').nth(2).selectOption({ label: 'Matelândia' });
    await dialog.getByRole('button', { name: 'Cadastrar usuário' }).click();

    const row = page.locator('tr', { hasText: userEmail });
    await expect(row).toContainText('Matelândia');

    // Regressão do bug real encontrado nesta feature: limpar a filial
    // (branchId null explícito) precisa mesmo desfazer a restrição, não
    // ser silenciosamente ignorado como um PATCH que omite o campo seria.
    await row.getByTitle('Editar usuário').click();
    await dialog.locator('select').nth(2).selectOption({ label: 'Todas as filiais do grupo' });
    await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(row).toContainText('Todas as filiais');

    // Limpeza: remove o usuário de teste criado por este run.
    await row.getByTitle('Excluir usuário').click();
    await page.getByRole('button', { name: 'Excluir definitivamente' }).click();
    await expect(row).toHaveCount(0);
  });
});

test.describe('Sidebar mostra o tenant da sessão', () => {
  test('shows the real company group name after logging in as gestor', async ({ page }) => {
    await loginAs(page, 'gestor@petsystem.local');

    await expect(page.locator('.shell__brand-unit').first()).toContainText(
      'Lar Cooperativa Agroindustrial',
    );
  });

  test('shows only the login screen (no shell) before any login', async ({ page }) => {
    await page.goto('/pet');

    await expect(page.getByRole('tab', { name: 'E-mail e senha' })).toBeVisible();
    await expect(page.locator('.shell__brand-unit')).toHaveCount(0);
  });
});

test.describe('Filial real no formulário de funcionário (não mockada)', () => {
  test('the "Unidade" dropdown reflects the branches of the logged-in tenant, not the hardcoded mock', async ({
    page,
  }) => {
    const suffix = Date.now();
    const groupName = `E2E Branch Dropdown Group ${suffix}`;
    const branchName = `E2E Filial Exclusiva ${suffix}`;
    const userEmail = `e2e-branch-dropdown-${suffix}@petsystem.local`;

    // Prepara um tenant novo com uma filial de nome que nunca aparece no
    // fallback mockado (Matelândia/Medianeira/Céu Azul/Itaipulândia/Missal).
    await loginAs(page, 'platform-admin@petsystem.local');
    await navButton(page, 'Empresas').click();
    await page.getByPlaceholder('Nome do novo grupo').fill(groupName);
    await page.getByRole('button', { name: 'Criar grupo' }).click();
    await expect(page.getByRole('button', { name: groupName })).toBeVisible();
    await page.getByPlaceholder('Nome da nova filial').fill(branchName);
    await page.getByRole('button', { name: 'Criar filial' }).click();
    await expect(page.getByText(branchName, { exact: true })).toBeVisible();

    await navButton(page, 'Usuários').click();
    await page.getByRole('button', { name: 'Cadastrar usuário' }).click();
    const userDialog = page.locator('.dialog');
    await userDialog.getByPlaceholder('ex. Bárbara M. Garlini').fill('E2E Branch Dropdown User');
    await userDialog.getByPlaceholder('nome@petsystem.local').fill(userEmail);
    await userDialog.getByPlaceholder('mínimo 6 caracteres').fill('senha123');
    await userDialog.locator('select').nth(0).selectOption({ label: 'Administrador' });
    await userDialog.locator('select').nth(1).selectOption({ label: groupName });
    await userDialog.getByRole('button', { name: 'Cadastrar usuário' }).click();
    await expect(page.locator('tr', { hasText: userEmail })).toBeVisible();

    // Loga como o admin desse tenant novo e confere o seletor de unidade
    // no cadastro de funcionário — loginAs já navega pra "/" de novo,
    // descartando a sessão anterior em memória.
    await loginAs(page, userEmail);
    await navButton(page, 'Funcionários').click();
    await page.getByRole('button', { name: 'Cadastrar funcionário' }).first().click();

    const teamDialog = page.locator('.dialog');
    await expect(teamDialog.locator('option', { hasText: branchName })).toHaveCount(1);
    await expect(teamDialog.locator('option', { hasText: 'Matelândia' })).toHaveCount(0);
  });
});

test.describe('Sessão não autenticada (fallback local)', () => {
  test('the login screen renders without a session, no crash and no menu', async ({ page }) => {
    await page.goto('/pet');

    // Sem login o app esconde o menu e os painéis: só a tela de acesso, que
    // precisa renderizar mesmo com as rotas protegidas respondendo 401.
    await expect(page.getByRole('tab', { name: 'Biometria do aparelho' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sair' })).toHaveCount(0);
  });
});
