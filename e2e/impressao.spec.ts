import { expect, test } from '@playwright/test';

/**
 * Impressão da PET: só o documento vai para o papel, solto no body (é o que
 * permite paginar), sempre com as nove seções.
 */
test('imprime a PET como documento formal, sem o aplicativo em volta', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  await page.route('**/api/leads', (route) => route.fulfill({ status: 202, body: '' }));
  await page.goto('/sandbox');
  await page.getByRole('radio', { name: /Gestor SESMT/ }).click();
  await page.getByLabel('Seu e-mail').fill('visitante@empresa.com.br');
  await page.getByRole('button', { name: 'Entrar no sandbox' }).click();
  await page.getByText('PET-2026-0015').first().click();
  await page.getByRole('button', { name: 'Imprimir PET' }).click();

  await page.emulateMedia({ media: 'print' });
  const doc = page.locator('body > app-pet-print-document.pet-print-root');
  await expect(doc).toBeVisible();
  await expect(page.locator('app-root')).toBeHidden();
  await expect(doc.locator('h2')).toHaveText([
    '1. Identificação do serviço',
    '2. Perigos e medidas de controle',
    '3. Medição atmosférica',
    '4. Equipe da permissão',
    '5. Lista de verificação',
    '6. Registro fotográfico do local',
    '7. Ocorrências durante a vigência',
    '8. Encerramento',
    '9. Assinaturas eletrônicas',
  ]);
  expect(await doc.evaluate((el) => getComputedStyle(el).position)).toBe('static');

  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(doc).toHaveCount(0);

  // Pelo painel de gestão a PET abre num diálogo: sai o mesmo documento.
  await page.emulateMedia({ media: 'screen' });
  await page.reload();
  await page.getByRole('button', { name: /Painel de gestão/ }).first().click();
  await page.locator('app-pet-manager .monitor-card', { hasText: 'PET-2026-0015' }).click();
  await page.locator('app-pet-manager .dialog').getByRole('button', { name: /Imprimir/ }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(doc).toBeVisible();
  await expect(doc.locator('h2')).toHaveCount(9);
  await expect(page.locator('app-root')).toBeHidden();
});
