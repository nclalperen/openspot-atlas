import limits from '@shared/config/limits.json';
import rules from '@shared/contracts/asn_rules.json';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { localTime } from '../src/time';
import { type Running, VENUE, good, reporter, startWorker } from './worker';

let api: Running;
beforeAll(async () => {
  api = await startWorker();
});
afterAll(() => api.stop());
beforeEach(() => api.run('DELETE FROM measurements; DELETE FROM daily_counters; DELETE FROM venue_overrides; DELETE FROM venue_aliases'));

const send = (change: object = {}, options: object = {}) => api.call('/v1/measurements', { body: { ...good, ...change }, ...options });
const outcome = (change: object = {}, options: object = {}) => api.outcome(send(change, options));
const today = () => localTime(new Date()).day;
const without = (key: string) => {
  const { [key as 'location']: _, ...rest } = good;
  return { raw: JSON.stringify(rest) };
};
const NO_LOCATION = { location: undefined };
const BACKGROUND = { source: 'android_bg', ...NO_LOCATION };

describe('an accepted test', () => {
  it('is saved without the position or IP address, and says when it will show', async () => {
    const reply = await send({}, { ip: '203.0.113.77' });
    expect(reply.status).toBe(201);
    const { status, visible_after } = await reply.json();
    expect(status).toBe('accepted');
    expect(Date.parse(visible_after)).toBeGreaterThan(Date.now());
    const [row] = await api.rows('measurements');
    expect(row).toEqual({
      venue_id: VENUE,
      day: today(),
      reporter: good.reporter,
      source: 'web',
      provider: 'cf_worker',
      time_bucket: localTime(new Date()).bucket,
      down_mbps: 42.6,
      up_mbps: 14.8,
      latency_ms: 9.4,
      down_capped: 0,
      up_capped: 0,
      server_code: 'IST',
      asn: 9121,
      rejected: 0,
    });
  });

  it('leaves no trace of the IP address or coordinates in any table', async () => {
    await send({ location: { lat: 40.990412345, lng: 29.027598765, accuracy_m: 21.25 } }, { ip: '203.0.113.77' });
    const tables = (await api.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%cf%'").all()).results;
    expect(tables.length).toBeGreaterThanOrEqual(7);
    for (const { name } of tables) {
      const text = JSON.stringify(await api.rows(String(name)));
      for (const secret of ['203.0.113.77', '40.9904', '29.0275987', '21.25']) expect(text).not.toContain(secret);
    }
  });

  it('costs 2 written rows: one for the test and one for the counter', async () => {
    await send();
    const again = await api.db.batch([
      api.db.prepare(
        "INSERT INTO measurements (venue_id, day, reporter, source, provider, time_bucket, down_mbps, up_mbps, latency_ms) VALUES ('v_x', '2026-01-01', '0000000000000009', 'web', 'cf_worker', 'weekend', 1, 1, 1)",
      ),
      api.db.prepare("INSERT INTO daily_counters VALUES ('2026-01-01', 'tests', 1) ON CONFLICT (day, kind) DO UPDATE SET n = n + 1"),
    ]);
    expect(again.map((r) => r.meta.rows_written)).toEqual([1, 1]);
    expect(await api.rows('daily_counters')).toContainEqual({ day: today(), kind: 'tests', n: 1 });
  });

  it('replaces an earlier test by the same person on the same day', async () => {
    await send();
    await send({ down_mbps: 30 });
    expect((await api.rows('measurements')).map((r) => r.down_mbps)).toEqual([30]);
    await send({ reporter: reporter(2) });
    expect(await api.rows('measurements')).toHaveLength(2);
  });

  it('does not bring back a test the maintainer rejected', async () => {
    await send();
    await api.run('UPDATE measurements SET rejected = 1');
    await send({ down_mbps: 30 });
    expect((await api.rows('measurements')).map((r) => r.rejected)).toEqual([1]);
  });
});

describe('check 1: the body', () => {
  const bad: [string, object, object?][] = [
    ['not JSON', {}, { raw: '{' }],
    ['a list', {}, { raw: '[]' }],
    ['null', {}, { raw: 'null' }],
    ['an unknown field', { wifi_name: 'x' }],
    ['__proto__', {}, { raw: `{"__proto__": {}, ${JSON.stringify(good).slice(1)}` }],
    ['an unknown field in location', { location: { ...good.location, altitude: 3 } }],
    ['another content type', {}, { headers: { 'Content-Type': 'text/plain' } }],
    ['a body over 4 KB', { reporter: 'a'.repeat(5000) }],
    ['a missing location', NO_LOCATION],
    ['a location from the collector', { source: 'android_bg' }],
    ['a bad venue ID', { venue_id: "v_1' OR 1=1" }],
    ['a bad reporter', { reporter: 'ABC' }],
    ['an unknown source', { source: 'ios' }],
    ['an unknown provider', { provider: 'ookla' }],
    ['zero download', { down_mbps: 0 }],
    ['a speed that rounds to zero', { up_mbps: 0.001 }],
    ['download above 5000', { down_mbps: 5000.1 }],
    ['negative upload', { up_mbps: -1 }],
    ['text for a number', { up_mbps: '14' }],
    ['latency below 0.5', { latency_ms: 0.4 }],
    ['latitude above 90', { location: { ...good.location, lat: 91 } }],
    ['negative accuracy', { location: { ...good.location, accuracy_m: -1 } }],
    ['text for a flag', { down_capped: 'no' }],
    ['a bad server code', { server_code: '<b>' }],
  ];
  it.each(bad)('refuses %s', async (_, change, options = {}) => {
    expect(await outcome(change, options)).toBe('400 INVALID_BODY');
    expect(await api.rows('measurements')).toEqual([]);
  });
  it.each(Object.keys(good))('refuses a body without %s', async (key) => {
    expect(await outcome({}, without(key))).toBe('400 INVALID_BODY');
  });
  it('accepts the exact limits', async () => {
    expect(await outcome({ down_mbps: 5000, up_mbps: 0.01, latency_ms: 0.5, server_code: null })).toBe('201');
  });
});

describe('checks 2 to 8', () => {
  it('2: needs the current consent', async () => {
    expect(await outcome({ consent_version: 0 })).toBe('400 CONSENT_REQUIRED');
    expect(await outcome({ consent_version: 2 })).toBe('400 CONSENT_REQUIRED');
  });

  it('3: slows down one address after 10 submissions, and nobody else', async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 10; i++) codes.add(await outcome({ reporter: reporter(i) }, { ip: '203.0.113.5' }));
    expect([...codes]).toEqual(['201']);
    expect(await outcome({}, { ip: '203.0.113.5' })).toBe('429 SLOW_DOWN');
    expect(await outcome({}, { ip: '203.0.113.6' })).toBe('201');
  });

  it.each(Object.keys(rules.vpn_or_datacenter))('4: refuses VPN and data centre network %s from every source', async (asn) => {
    expect(await outcome({}, { asn: Number(asn) })).toBe('422 VPN_OR_DATACENTER');
    expect(await outcome(BACKGROUND, { asn: Number(asn) })).toBe('422 VPN_OR_DATACENTER');
  });

  it.each(Object.keys(rules.mobile))('5: refuses mobile network %s from the web only', async (asn) => {
    expect(await outcome({}, { asn: Number(asn) })).toBe('422 MOBILE_NETWORK');
    expect(await outcome({ source: 'android_manual' }, { asn: Number(asn) })).toBe('201');
    expect(await outcome(BACKGROUND, { asn: Number(asn) })).toBe('201');
  });

  it.each([...Object.keys(rules.never_block), null])('4 and 5: never refuse network %s', async (asn) => {
    expect(await outcome({}, { asn: asn && Number(asn) })).toBe('201');
  });

  it('6: needs a venue we have, and follows one replaced ID', async () => {
    expect(await outcome({ venue_id: 'v_000000000000' })).toBe('404 VENUE_NOT_FOUND');
    await api.run(`INSERT INTO venue_aliases VALUES ('v_000000000000', '${VENUE}')`);
    expect(await outcome({ venue_id: 'v_000000000000' })).toBe('201');
    expect((await api.rows('measurements')).map((r) => r.venue_id)).toEqual([VENUE]);
  });

  it.each(['delisted', 'closed'])('6: refuses a %s venue', async (status) => {
    await api.run(`INSERT INTO venue_overrides VALUES ('${VENUE}', '${status}', NULL, '2026-12-22')`);
    expect(await outcome()).toBe('404 VENUE_NOT_FOUND');
  });

  it('6: refuses an inactive venue', async () => {
    await api.run('UPDATE venues SET active = 0');
    expect(await outcome()).toBe('404 VENUE_NOT_FOUND');
    await api.run('UPDATE venues SET active = 1');
  });

  it('7: checks accuracy and distance', async () => {
    const at = (lat: number, lng: number, accuracy_m: number) => outcome({ location: { lat, lng, accuracy_m } });
    expect(await at(40.9903, 29.0275, 100)).toBe('201');
    expect(await at(40.9903, 29.0275, 100.1)).toBe('422 LOW_ACCURACY');
    // 83.6 m away, with a radius of 65 m
    expect(await at(40.9909, 29.0281, 18)).toBe('422 TOO_FAR');
    expect(await at(40.9909, 29.0281, 19)).toBe('201');
    // 155.7 m away: over the 150 m ceiling even with poor accuracy
    expect(await at(40.9917, 29.0275, 100)).toBe('422 TOO_FAR');
  });

  it('8: stops at 30 tests a day per venue, except for a replacement', async () => {
    const values = Array.from({ length: 30 }, (_, i) => `('${VENUE}', '${today()}', '${reporter(100 + i)}', 'web', 'cf_worker', 'weekend', 1, 1, 1)`);
    await api.run(
      `INSERT INTO measurements (venue_id, day, reporter, source, provider, time_bucket, down_mbps, up_mbps, latency_ms) VALUES ${values.join()}`,
    );
    expect(await outcome()).toBe('429 VENUE_LIMIT');
    expect(await outcome({ reporter: reporter(100) })).toBe('201');
  });

  it('8: stops at the daily limit for the city', async () => {
    await api.run(`INSERT INTO daily_counters VALUES ('${today()}', 'tests', ${limits.tests_per_day - 1})`);
    expect(await outcome()).toBe('201');
    expect(await outcome({ reporter: reporter(2) })).toBe('429 DAILY_LIMIT');
  });

  it('runs the checks in the documented order', async () => {
    const everythingWrong = { consent_version: 0, venue_id: 'v_000000000000', location: { lat: 0, lng: 0, accuracy_m: 900 } };
    expect(await outcome({ ...everythingWrong, extra: 1 }, { asn: 13335 })).toBe('400 INVALID_BODY');
    expect(await outcome(everythingWrong, { asn: 13335 })).toBe('400 CONSENT_REQUIRED');
    const { consent_version: _, ...rest } = everythingWrong;
    expect(await outcome(rest, { asn: 13335 })).toBe('422 VPN_OR_DATACENTER');
    expect(await outcome(rest, { asn: 16135 })).toBe('422 MOBILE_NETWORK');
    expect(await outcome(rest)).toBe('404 VENUE_NOT_FOUND');
    expect(await outcome({ location: rest.location })).toBe('422 LOW_ACCURACY');
  });
});

it('refuses every test while testing is switched off', async () => {
  const off = await startWorker({ SPEED_TEST_ENABLED: 'false' });
  expect(await off.outcome(off.call('/v1/measurements', { body: good }))).toBe('503 TESTING_OFF');
  expect(await off.rows('measurements')).toEqual([]);
  await off.stop();
});
