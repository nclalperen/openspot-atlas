import { readFileSync } from 'node:fs';
import limits from '@shared/config/limits.json';
import vectors from '@shared/contracts/test_vectors.json';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildMetrics } from '../../snapshot/src/build.ts';
import { downloadAll } from '../../snapshot/src/download.ts';
import { haversine } from '../src/guards/location';
import { SNAPSHOT_MINUTE, addDays, localTime, nextSnapshot } from '../src/time';
import { PAGES, type Running, TOKEN, VENUE, good, reporter, startWorker } from './worker';

let api: Running;
beforeAll(async () => {
  api = await startWorker({ DEV_ORIGIN: 'http://localhost:5173' });
});
afterAll(() => api.stop());
beforeEach(() => api.run('DELETE FROM measurements; DELETE FROM tag_votes; DELETE FROM owner_requests; DELETE FROM daily_counters'));

const read = (path: string, token: string | null = TOKEN) =>
  api.call(`/v1/internal/${path}`, { method: 'GET', headers: token === null ? {} : { Authorization: `Bearer ${token}` } });
const addTest = (day: string, by: string, extra = '') =>
  `INSERT INTO measurements (venue_id, day, reporter, source, provider, time_bucket, down_mbps, up_mbps, latency_ms, asn)
   VALUES ('${VENUE}', '${day}', '${by}', 'web', 'cf_worker', 'weekend', 50, 20, 9, 9121)${extra};`;

describe('export for the snapshot job', () => {
  it.each([null, '', 'wrong', `${TOKEN}x`])('is closed to token %j', async (token) => {
    for (const path of ['export?table=measurements', 'waiting']) expect(await api.outcome(read(path, token))).toBe('401 UNAUTHORIZED');
  });

  it('is closed to everyone when no token is set', async () => {
    const open = await startWorker({ EXPORT_TOKEN: '' });
    for (const headers of [{}, { Authorization: 'Bearer ' }, { Authorization: 'Bearer undefined' }] as Record<string, string>[]) {
      expect(await open.outcome(open.call('/v1/internal/waiting', { method: 'GET', headers }))).toBe('401 UNAUTHORIZED');
    }
    await open.stop();
  });

  it('gives every accepted row once, page by page', async () => {
    const values = Array.from({ length: 2300 }, (_, i) => `('${VENUE}', '${addDays('2026-01-01', i % 100)}', '${reporter(i)}', 'web', 'cf_worker', 'weekend', 1, 1, 1)`);
    const columns = '(venue_id, day, reporter, source, provider, time_bucket, down_mbps, up_mbps, latency_ms)';
    // D1 refuses statements over 100 KB.
    for (let i = 0; i < values.length; i += 500) await api.run(`INSERT INTO measurements ${columns} VALUES ${values.slice(i, i + 500).join()}`);
    await api.run(`UPDATE measurements SET rejected = 1 WHERE reporter = '${reporter(5)}'`);
    const seen = new Set<string>();
    let next: string | null = '';
    let pages = 0;
    while (next !== null) {
      const page: { fields: string[]; rows: string[][]; next: string | null } = await (
        await read(`export?table=measurements${next && `&after=${encodeURIComponent(next)}`}`)
      ).json();
      for (const row of page.rows) seen.add(String(row[page.fields.indexOf('reporter')]));
      next = page.next;
      pages++;
    }
    expect([seen.size, pages]).toEqual([2299, 3]);
    expect(seen.has(reporter(5))).toBe(false);
  });

  it('gives the snapshot job what it needs to score a real submission', async () => {
    await api.call('/v1/measurements', { body: { ...good, down_capped: true } });
    await api.call('/v1/measurements', { body: { ...good, down_mbps: 20, reporter: reporter(2) } });
    await api.call(`/v1/venues/${VENUE}/tags`, { body: { reporter: reporter(1), votes: { quota: 'data_capped', quota_mb: 500 } } });
    const get = async (url: string | URL | Request) => {
      const { pathname, search } = new URL(String(url));
      return (await read(pathname.replace('/v1/internal/', '') + search)) as unknown as Response;
    };
    const data = await downloadAll({ base: 'http://api.test', token: TOKEN, fetch: get as typeof fetch });
    const { day } = localTime(new Date());
    const metrics = buildMetrics(data, { region: 'istanbul', aliases: {}, today: day, generatedAt: '' });
    expect(metrics.venues[VENUE]).toMatchObject({ tier: 'tested', confidence: 'medium', tests: 2, people: 2, last_day: day, down: 20, up: 14.8, server: 'IST' });
    expect(metrics.tags[VENUE]).toEqual({ quota: ['data_capped', 1], quota_mb: ['500', 1] });
  });

  it('never includes owner contacts, network numbers or other tables', async () => {
    await api.run(addTest('2026-12-20', reporter(1)));
    await api.run(`INSERT INTO owner_requests VALUES ('r1', '${VENUE}', 'delist_venue', 'owner@example.com', '{}', 'pending', '2026-12-20', '2027-03-20')`);
    expect(await api.outcome(read('export?table=owner_requests'))).toBe('400 INVALID_BODY');
    expect(await api.outcome(read('export?table=constructor'))).toBe('400 INVALID_BODY');
    expect(await api.outcome(read('export?table=measurements&after=a|b'))).toBe('400 INVALID_BODY');
    const { fields } = await (await read('export?table=measurements')).json();
    expect(fields).not.toContain('asn');
    expect(await (await read('waiting')).json()).toEqual({ owner_requests: 1 });
  });
});

describe('daily cleanup', () => {
  it('deletes exactly what is past its keeping time', async () => {
    const now = new Date('2026-12-22T01:41:00Z');
    const ago = (days: number) => addDays('2026-12-22', -days);
    await api.run(addTest(ago(180), reporter(1)) + addTest(ago(181), reporter(2)));
    await api.run(
      `INSERT INTO tag_votes VALUES ('${VENUE}', 'ethernet', '${reporter(1)}', 'yes', '${ago(180)}'), ('${VENUE}', 'ethernet', '${reporter(2)}', 'yes', '${ago(181)}')`,
    );
    const request = (id: string, until: string) => `('${id}', '${VENUE}', 'delist_venue', 'owner@example.com', '{}', 'pending', '2026-01-01', '${until}')`;
    await api.run(`INSERT INTO owner_requests VALUES ${request('keep', '2026-12-23')}, ${request('drop', '2026-12-22')}`);
    await api.run(`INSERT INTO daily_counters VALUES ('${ago(7)}', 'tests', 1), ('${ago(8)}', 'tests', 1)`);
    expect((await api.cron(now)).outcome).toBe('ok');
    expect((await api.rows('measurements')).map((r) => r.day)).toEqual([ago(180)]);
    expect((await api.rows('tag_votes')).map((r) => r.day)).toEqual([ago(180)]);
    expect((await api.rows('owner_requests')).map((r) => r.id)).toEqual(['keep']);
    expect((await api.rows('daily_counters')).map((r) => r.day)).toEqual([ago(7)]);
  });
});

describe('web access', () => {
  const allowed = async (origin: string, path = '/v1/measurements', method = 'OPTIONS') =>
    (await api.call(path, { method, headers: { Origin: origin } })).headers.get('Access-Control-Allow-Origin');

  it('answers only the sites in endpoints.json, and never opens the export', async () => {
    for (const origin of [PAGES, 'https://appassets.androidplatform.net', 'http://localhost:5173']) expect(await allowed(origin)).toBe(origin);
    for (const origin of ['https://evil.example', 'null', `${PAGES}.evil.example`]) expect(await allowed(origin)).toBeNull();
    expect(await allowed(PAGES, '/v1/internal/waiting', 'GET')).toBeNull();
  });
  it('lets the site read a refusal, so it can explain it', async () => {
    const reply = await api.call('/v1/measurements', { raw: '{', headers: { Origin: PAGES } });
    expect([reply.status, reply.headers.get('Access-Control-Allow-Origin')]).toEqual([400, PAGES]);
  });
  it('reports its state without the database', async () => {
    const reply = await api.call('/v1/health', { method: 'GET' });
    expect(await reply.json()).toEqual({ status: 'ok', version: '0.1.0', testing: true });
    expect(reply.headers.get('Cache-Control')).toBe('no-store');
  });
  it('refuses unknown paths and methods', async () => {
    expect(await api.outcome(api.call('/v1/users', { method: 'GET' }))).toBe('404 NOT_FOUND');
    expect(await api.outcome(api.call('/v1/measurements', { method: 'GET' }))).toBe('405 METHOD_NOT_ALLOWED');
    expect(await api.outcome(api.call('/v1/internal/waiting', { method: 'POST', body: {} }))).toBe('405 METHOD_NOT_ALLOWED');
  });
  it('does not reveal why the database failed', async () => {
    const broken = await startWorker();
    await broken.run('DROP TABLE venue_overrides');
    const reply = await broken.call(`/v1/venues/${VENUE}/owner-request`, { body: { request_type: 'delist_venue', contact: 'owner@example.com' } });
    expect([reply.status, await reply.text()]).toEqual([500, expect.not.stringMatching(/venue_overrides|SQL/)]);
    await broken.stop();
  });
});

describe('time and place', () => {
  it.each([
    ['2026-12-21T02:59:00Z', '2026-12-21', 'weekday_pm'], // Monday 05:59
    ['2026-12-21T03:00:00Z', '2026-12-21', 'weekday_am'], // 06:00
    ['2026-12-21T09:59:00Z', '2026-12-21', 'weekday_am'], // 12:59
    ['2026-12-21T10:00:00Z', '2026-12-21', 'weekday_pm'], // 13:00
    ['2026-12-25T20:59:00Z', '2026-12-25', 'weekday_pm'], // Friday 23:59
    ['2026-12-25T21:00:00Z', '2026-12-26', 'weekend'], // Saturday 00:00
    ['2026-12-27T20:59:00Z', '2026-12-27', 'weekend'], // Sunday 23:59
    ['2026-12-31T21:00:00Z', '2027-01-01', 'weekday_pm'], // Friday 00:00, new year
  ])('%s is %s, %s in Istanbul', (time, day, bucket) => expect(localTime(new Date(time))).toEqual({ day, bucket }));

  it.each([
    ['2026-12-22T00:00:00Z', '2026-12-22T00:23:00Z'],
    ['2026-12-22T00:23:00Z', '2026-12-22T06:23:00Z'],
    ['2026-12-22T17:59:00Z', '2026-12-22T18:23:00Z'],
    ['2026-12-31T23:00:00Z', '2027-01-01T00:23:00Z'],
  ])('after %s the next snapshot is %s', (now, next) => expect(nextSnapshot(new Date(now))).toBe(next));

  it('uses the same schedule as the publishing workflow', () => {
    const workflow = readFileSync(new URL('../../.github/workflows/publish.yml', import.meta.url), 'utf8');
    expect(workflow).toContain(`cron: '${SNAPSHOT_MINUTE} */6 * * *'`);
  });
  it('measures distance like the other modules', () => {
    const { a, b, metres } = vectors.haversine;
    const point = ([lat = 0, lng = 0]: number[]) => ({ lat, lng });
    expect(haversine(point(a), point(b))).toBeCloseTo(metres, 1);
  });
  it('does what the privacy policy promises, in both languages', () => {
    const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
    const policy = read('PRIVACY_POLICY.md');
    expect(limits.keep_votes_days).toBe(limits.keep_tests_days);
    expect(policy).toContain(`testleri ve oyları ${limits.keep_tests_days} gün`);
    expect(policy).toContain(`tests and votes for ${limits.keep_tests_days} days`);
    expect(policy).toContain(`kararımızdan ${limits.keep_decided_owner_requests_days} gün sonra`);
    expect(policy).toContain(`${limits.keep_decided_owner_requests_days} days after our decision`);
    expect(policy).toContain(`gönderdiğin günden ${limits.keep_owner_requests_days} gün sonra`);
    expect(policy).toContain(`${limits.keep_owner_requests_days} days after you sent it`);
    expect(policy).toContain('Database: European Union');
    expect(read('worker-api/wrangler.jsonc')).toMatch(/"database_name": "openspot-atlas", "jurisdiction": "eu"/);
  });
});
