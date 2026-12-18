import { test, expect } from '@playwright/test';
import { SEED_USERS } from './seed';
import { loginViaApi, uniqueTag } from './helpers';

test('从设置注册、编辑并立即授权自己的 OAuth 应用', async ({ page }) => {
  await loginViaApi(page, SEED_USERS.inviter.username);
  await page.goto('/settings#developer');
  await page.locator('a[href="/settings/developer"]').click();
  const path = '/api/oauth/applications';
  const callback = 'https://app.example.org/login';
  const name = uniqueTag();
  await page.locator('#oauth-name').fill(name);
  await page.locator('#oauth-redirect').fill(callback);
  const created = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST');
  await page.locator('form.admin-oauth-create button[type=submit]').click();
  const response = await created;
  expect(response.status()).toBe(200);
  const { application, clientId } = await response.json();
  await page.getByRole('dialog').locator('button.btn-primary').click();
  const row = page.locator(`[data-app-id="${application.id}"]`);
  await row.getByRole('button', { name: '编辑' }).click();
  await row.locator(`#oauth-name-${application.id}`).fill(name + '-edited');
  const saved = page.waitForResponse(r => r.url().endsWith(path + '/' + application.id) && r.request().method() === 'PATCH');
  await row.locator('button[type=submit]').click();
  expect((await (await saved).json()).application.name).toBe(name + '-edited');

  const query = new URLSearchParams({ client_id: clientId, redirect_uri: callback, response_type: 'code' });
  await page.goto('/oauth/authorize?' + query);
  await page.route(callback + '**', route => route.fulfill({ body: 'ok' }));
  await page.getByRole('button', { name: '授权', exact: true }).click();
  await page.waitForURL(callback + '?code=*');
  expect(new URL(page.url()).searchParams.get('code')).toBeTruthy();
});
