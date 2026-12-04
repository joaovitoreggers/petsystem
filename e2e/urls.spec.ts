import { expect, test } from '@playwright/test';

/** O link público leva um token próprio, e endereço adulterado não chega a lugar nenhum. */
test('o link de evacuação abre só com o token; adulterado não chama a API', async ({ page, request }) => {
  const login = await request.post('/api/auth/login', {
    data: { email: 'gestor@petsystem.local', password: 'senha123' },
  });
  const headers = { Authorization: `Bearer ${(await login.json()).accessToken}` };
  const alert = await (await request.post('/api/evacuation/trigger', { headers, data: {} })).json();
  const token = String(alert.statusUrl).split('/status/')[1];
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

  await page.goto(`/status/${token}`);
  await expect(page.locator('app-pet-evacuation-status')).toContainText('EVACUAÇÃO EM ANDAMENTO');

  const apiCalls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/')) apiCalls.push(r.url());
  });
  let dialogs = 0;
  page.on('dialog', (d) => {
    dialogs++;
    void d.dismiss();
  });
  for (const bad of [alert.alertId, "1'%20OR%20'1'='1", '%3Cimg%20src=x%20onerror=alert(1)%3E', `${token}x`]) {
    await page.goto(`/status/${bad}`);
    await expect(page.locator('app-pet-evacuation-status')).toContainText('Alerta não encontrado');
  }
  expect(apiCalls).toEqual([]);
  expect(dialogs).toBe(0);

  // Direto na API, pelo nginx: recusado antes de qualquer consulta.
  for (const url of [`/api/evacuation/public/${alert.alertId}`, "/api/work-permits/1'%20OR%201=1", '/api/work-permits?x=1']) {
    expect([url, (await request.get(url, { headers })).status()]).toEqual([url, 400]);
  }
  await request.post(`/api/evacuation/${alert.alertId}/resolve`, { headers });
});
