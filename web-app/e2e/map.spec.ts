import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';

const PLAIN = { version: 8, sources: {}, layers: [{ id: 'b', type: 'background', paint: { 'background-color': '#ddd' } }] };
const TILES = /tiles\.openfreemap\.org/;

let problems: string[];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await page.route(TILES, (route) => route.fulfill({ json: PLAIN }));
});
test.afterEach(() => expect(problems).toEqual([]));

const open = async (page: Page, path = './') => {
  await page.goto(path);
  await expect(page.locator('[data-map-ready=true]')).toBeAttached();
};
const total = async (page: Page) => Number((await page.locator('#results h2').innerText()).match(/[\d,.]+/)?.[0].replace(/\D/g, ''));
const rows = (page: Page) => page.locator('#panel-body li button');

test('shows the map and the list, and talks to no other host', async ({ page, baseURL }) => {
  const hosts = new Set<string>();
  page.on('request', (r) => r.url().startsWith('http') && hosts.add(new URL(r.url()).origin));
  await open(page);
  await expect(rows(page).first()).toBeVisible();
  expect(await total(page)).toBeGreaterThan(50);
  await expect(page.getByText('No speeds yet.')).toBeVisible();
  hosts.delete(new URL(baseURL ?? '').origin);
  expect([...hosts]).toEqual(['https://tiles.openfreemap.org']);
});

test('category filters change the count', async ({ page }) => {
  await open(page);
  const before = await total(page);
  await page.getByRole('button', { name: 'Cafés' }).click();
  await expect.poll(() => total(page)).toBeLessThan(before);
  await page.getByRole('button', { name: 'Cafés' }).click();
  await page.getByRole('button', { name: 'Bookshops' }).click();
  await expect.poll(() => total(page)).toBeGreaterThan(before);
});

test('search ignores Turkish letters and finds districts', async ({ page }) => {
  await open(page);
  await page.getByRole('searchbox').fill('uskudar deneme');
  await expect(page.locator('#results h2')).toHaveText('1 place found');
  await expect(rows(page).first()).toContainText('Üsküdar Deneme Kafe');
  await page.getByRole('searchbox').fill('kadikoy');
  await expect(rows(page).first()).toContainText('Kadıköy');
  await page.getByRole('button', { name: 'Go to Kadıköy' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await page.getByRole('searchbox').fill('zzzz');
  await expect(page.getByText('Nothing matches “zzzz”')).toBeVisible();
});

test('keeps what was typed while the places were still loading', async ({ page }) => {
  let release = () => {};
  const typed = new Promise<void>((done) => {
    release = done;
  });
  await page.route('**/istanbul.catalog.v1.json', async (route) => {
    await typed;
    await route.continue();
  });
  await page.goto('./');
  await page.getByRole('searchbox').fill('uskudar deneme');
  release();
  await expect(page.locator('#results h2')).toHaveText('1 place found');
  await expect(page.getByRole('searchbox')).toHaveValue('uskudar deneme');
});

test('the list works with the keyboard alone', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard');
  await open(page);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the list of places' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const row = rows(page).first();
  await expect(row).toBeFocused();
  const name = await row.locator('.font-semibold').innerText();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name, level: 2 })).toBeFocused();
  const sameRow = rows(page).filter({ hasText: name }).first();
  await page.keyboard.press('Escape');
  await expect(sameRow).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(sameRow).toBeFocused();
});

test('a venue has its own link, and its pin can be clicked', async ({ page }) => {
  await open(page);
  await page.getByRole('searchbox').fill('uskudar deneme');
  await rows(page).first().click();
  const heading = page.getByRole('heading', { name: 'Üsküdar Deneme Kafe' });
  await expect(heading).toBeVisible();
  await expect(page.getByText('No one has tested this place yet.')).toBeVisible();
  const link = page.url();
  expect(link).toMatch(/#v_[0-9a-f]{12}$/);

  await page.goBack();
  await expect(heading).toBeHidden();
  await page.goto('about:blank');
  await open(page, link);
  await expect(heading).toBeVisible();

  // The map has moved to the venue, so its pin is in the middle.
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Back to the list' }).click();
  await expect(heading).toBeHidden();
  await page.waitForTimeout(500);
  const box = await page.locator('canvas.maplibregl-canvas').boundingBox();
  if (!box) throw new Error('no map');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(heading).toBeVisible();
});

test('switches language and remembers it', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Türkçe' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await expect(page.getByRole('button', { name: 'Kafeler' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Kafeler' })).toBeVisible();
});

test('measured speeds appear on the list, in the panel and in the filters', async ({ page }) => {
  let id = '';
  await page.route('**/istanbul.manifest.v1.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    manifest.files.metrics = { path: 'istanbul.metrics.v1.json' };
    await route.fulfill({ json: manifest });
  });
  await page.route('**/istanbul.metrics.v1.json', async (route) => {
    const catalog = await (await page.request.get('./data/istanbul.catalog.v1.json')).json();
    id = catalog.venues.find((v: string[]) => v[1] === 'Deneme Kafe')[0];
    const score = { tier: 'tested', confidence: 'medium', tests: 6, people: 3, last_day: '2026-12-18', down: 42.1, up: 12.4 };
    const rest = { up_p25: 6.2, latency: 9.4, server: 'IST', down_at_least: false, up_at_least: false, buckets: {} };
    await route.fulfill({ json: { version: 1, region: 'istanbul', generated_at: '2026-12-22T00:00:00Z', venues: { [id]: { ...score, ...rest } }, tags: {}, owner_facts: {}, hidden: [] } });
  });
  await open(page);
  await expect(page.getByText('No speeds yet.')).toBeHidden();
  await expect(rows(page).first()).toContainText('Deneme Kafe');
  await page.getByLabel('Upload, at least').selectOption('10');
  await expect(page.locator('#results h2')).toHaveText('1 place on this part of the map');
  await rows(page).first().click();
  await expect(page.getByText('42.1 Mbps')).toBeVisible();
  await expect(page.getByText('At least 3 people')).toBeVisible();
});

test('the list still works when the map background fails', async ({ page }) => {
  await page.unroute(TILES);
  await page.route(TILES, (route) => route.fulfill({ status: 503 }));
  await page.goto('./');
  await expect(page.getByText('The map background could not be loaded.')).toBeVisible();
  await expect(rows(page).first()).toBeVisible();
  problems = problems.filter((p) => !p.includes('503') && !p.includes('Service Unavailable'));
});

test('the list still works when the map code cannot be downloaded', async ({ page }) => {
  await page.route('**/MapView-*.js', (route) => route.abort());
  await page.goto('./');
  await expect(page.getByText('The map background could not be loaded.')).toBeVisible();
  await rows(page).first().click();
  await expect(page.getByText('No one has tested this place yet.')).toBeVisible();
  problems = problems.filter((p) => !p.includes('ERR_FAILED'));
});

test('offers another try when the places cannot be loaded', async ({ page }) => {
  await page.route('**/istanbul.catalog.v1.json', (route) => route.fulfill({ status: 500 }), { times: 1 });
  await page.goto('./');
  await expect(page.getByRole('alert')).toContainText('could not be loaded');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(rows(page).first()).toBeVisible();
  problems = problems.filter((p) => !p.includes('500'));
});

test('phone: the list can be folded away', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout only');
  await open(page);
  await page.getByRole('button', { name: 'Show map' }).click();
  await expect(rows(page).first()).toBeHidden();
  await page.getByRole('button', { name: 'Show list' }).click();
  await expect(rows(page).first()).toBeVisible();
});

test('has no accessibility violations', async ({ page }) => {
  await open(page);
  const check = async () => {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
  };
  await check();
  await rows(page).first().click();
  await check();
  await page.getByRole('button', { name: 'About' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});
