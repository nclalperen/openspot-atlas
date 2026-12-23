import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';
import { OWNER_API, OWNER_SITE } from '../playwright.config';

const PLAIN = { version: 8, sources: {}, layers: [{ id: 'b', type: 'background', paint: { 'background-color': '#ddd' } }] };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await page.route(/tiles\.openfreemap\.org/, (route) => route.fulfill({ json: PLAIN }));
});
test.afterEach(() => expect(problems).toEqual([]));

/** Answers owner requests in place of the API, and returns what was sent. */
async function simulateApi(page: Page, status = 201, body: object = { status: 'received' }) {
  const sent: { path: string; body: unknown }[] = [];
  await page.route(`${OWNER_API}/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    sent.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() });
    await route.fulfill({ status, headers: CORS, json: body });
  });
  return sent;
}

async function openForm(page: Page) {
  await page.goto(OWNER_SITE);
  await page.getByRole('searchbox').fill('uskudar deneme');
  await page.locator('#panel-body li button').filter({ hasText: 'Üsküdar Deneme Kafe' }).click();
  await page.getByRole('button', { name: 'Do you run this place?' }).click();
  await expect(page.getByRole('dialog')).toContainText('Üsküdar Deneme Kafe');
}

test('the published site offers no owner form while the API is off', async ({ page }) => {
  await page.goto('./');
  await page.locator('#panel-body li button').first().click();
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Do you run this place?' })).toHaveCount(0);
  await page.getByRole('button', { name: 'About' }).click();
  await expect(page.getByRole('dialog')).toContainText('No account, cookies');
  await expect(page.getByRole('link', { name: 'Read the privacy policy' })).toHaveCount(0);
});

test('the form and the About window link the privacy policy in the chosen language', async ({ page }) => {
  const policy = 'https://github.com/nclalperen/openspot-atlas/blob/main/PRIVACY_POLICY.md';
  await openForm(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('link', { name: 'Read the privacy policy' })).toHaveAttribute('href', `${policy}#english`);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Türkçe' }).click();
  await page.getByRole('button', { name: 'Hakkında' }).click();
  await expect(dialog.getByRole('link', { name: 'Gizlilik politikasını oku' })).toHaveAttribute('href', `${policy}#türkçe`);
});

test('an owner can send a correction', async ({ page }) => {
  const sent = await simulateApi(page);
  await openForm(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Your email or phone number').fill('owner@example.com');
  await dialog.getByRole('button', { name: 'Send request' }).click();
  await expect(dialog.getByText('Choose at least one correction or write a message.')).toBeVisible();
  expect(sent).toEqual([]);

  await dialog.getByLabel('Wi-Fi login').selectOption('Code on the receipt');
  await dialog.getByLabel('Wi-Fi limit').selectOption('Time limit');
  // Changing one's mind and back again must keep the answers.
  await dialog.getByLabel('Remove it from the map').check();
  await expect(dialog.getByLabel('Wi-Fi login')).toBeHidden();
  await dialog.getByLabel('Correct the information').check();
  await dialog.getByLabel('Limit in minutes').fill('90');
  await dialog.getByRole('button', { name: 'Send request' }).click();

  await expect(dialog.getByRole('heading', { name: 'Request sent' })).toBeFocused();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.path).toMatch(/^\/v1\/venues\/v_[0-9a-f]{12}\/owner-request$/);
  expect(sent[0]?.body).toEqual({
    request_type: 'update_specs',
    contact: 'owner@example.com',
    facts: { access: 'receipt_code', quota: 'time_capped', quota_minutes: 90 },
  });
});

test('an owner can ask for removal, and needs only a contact', async ({ page }) => {
  const sent = await simulateApi(page);
  await openForm(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Remove it from the map').check();
  await dialog.getByRole('button', { name: 'Send request' }).click();
  expect(sent).toEqual([]);
  await dialog.getByLabel('Your email or phone number').fill('+90 555 000 00 00');
  await dialog.getByRole('button', { name: 'Send request' }).click();
  await expect(dialog.getByText('Someone will check it first')).toBeVisible();
  expect(sent[0]?.body).toEqual({ request_type: 'delist_venue', contact: '+90 555 000 00 00' });
});

test('a refusal is explained and nothing typed is lost', async ({ page }) => {
  await simulateApi(page, 429, { error: { code: 'DAILY_LIMIT', message: 'x' } });
  await openForm(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Mark it as closed').check();
  await dialog.getByLabel('Your email or phone number').fill('owner@example.com');
  await dialog.getByRole('button', { name: 'Send request' }).click();
  await expect(dialog.getByText("Today's limit has been reached.")).toBeVisible();
  await expect(dialog.getByLabel('Your email or phone number')).toHaveValue('owner@example.com');
  problems = problems.filter((p) => !p.includes('429'));
});

test('a removed place disappears from the list and from its own link', async ({ page }) => {
  const catalog = await (await page.request.get(`${OWNER_SITE}data/istanbul.catalog.v1.json`)).json();
  const id = catalog.venues.find((v: string[]) => v[1] === 'Deneme Kafe')[0];
  await page.route('**/istanbul.manifest.v1.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    manifest.files.metrics = { path: 'istanbul.metrics.v1.json' };
    await route.fulfill({ json: manifest });
  });
  const metrics = { version: 1, region: 'istanbul', generated_at: '', venues: {}, tags: {}, owner_facts: {}, hidden: [id] };
  await page.route('**/istanbul.metrics.v1.json', (route) => route.fulfill({ json: metrics }));
  await page.goto(`${OWNER_SITE}#${id}`);
  await expect(page.locator('#results h2')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Deneme Kafe', exact: true })).toHaveCount(0);
  await page.getByRole('searchbox').fill('deneme kafe');
  await expect(page.locator('#panel-body li button').filter({ hasText: /^Deneme Kafe/ })).toHaveCount(0);
});

test('the form has no accessibility violations and closes with Escape', async ({ page }) => {
  await openForm(page);
  await page.getByLabel('Wi-Fi limit').selectOption('Data limit');
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Üsküdar Deneme Kafe' })).toBeVisible();
});
