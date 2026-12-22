import limits from '@shared/config/limits.json';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, localTime } from '../src/time';
import { type Running, VENUE, reporter, startWorker } from './worker';

let api: Running;
beforeAll(async () => {
  // Owner requests and tags must work even while speed tests are switched off.
  api = await startWorker({ SPEED_TEST_ENABLED: 'false' });
});
afterAll(() => api.stop());
beforeEach(() =>
  api.run('DELETE FROM tag_votes; DELETE FROM owner_requests; DELETE FROM daily_counters; DELETE FROM venue_overrides; DELETE FROM venue_aliases'),
);
const today = () => localTime(new Date()).day;

describe('tag votes', () => {
  const vote = (votes: unknown, by = 1, options: object = {}) =>
    api.outcome(api.call(`/v1/venues/${VENUE}/tags`, { body: { reporter: reporter(by), votes }, ...options }));
  const saved = async () => (await api.rows('tag_votes')).map((r) => [r.field, r.value]);

  it('saves one row per field, and a new vote replaces the old one', async () => {
    expect(await vote({ power_outlets: 'many', noise_level: 'quiet' })).toBe('201');
    expect(await vote({ power_outlets: 'few' })).toBe('201');
    expect(await saved()).toEqual([['noise_level', 'quiet'], ['power_outlets', 'few']]);
    expect(await vote({ power_outlets: 'many' }, 2)).toBe('201');
    expect(await saved()).toHaveLength(3);
    expect(await api.rows('daily_counters')).toEqual([{ day: today(), kind: 'tag_votes', n: 4 }]);
  });

  it('keeps the size of a quota together with its kind', async () => {
    expect(await vote({ access: 'receipt_code', quota: 'time_capped', quota_minutes: 90 })).toBe('201');
    expect(await saved()).toEqual([['access', 'receipt_code'], ['quota', 'time_capped:90']]);
    expect(await vote({ quota: 'unlimited' })).toBe('201');
    expect(await saved()).toContainEqual(['quota', 'unlimited']);
  });

  it.each([
    [{}],
    [null],
    [{ power_outlets: 'loads' }],
    [{ access: 'unknown' }],
    [{ wifi_name: 'x' }],
    [{ quota: 'data_capped' }],
    [{ quota: 'data_capped', quota_minutes: 60 }],
    [{ quota: 'data_capped', quota_mb: 1.5 }],
    [{ quota: 'data_capped', quota_mb: 0 }],
    [{ quota: 'unlimited', quota_mb: 500 }],
    [{ quota_mb: 500 }],
  ])('refuses %j', async (votes) => {
    expect(await vote(votes)).toBe('400 INVALID_BODY');
    expect(await saved()).toEqual([]);
  });

  it('refuses a venue that is unknown or no longer listed', async () => {
    const body = { reporter: reporter(1), votes: { ethernet: 'yes' } };
    expect(await api.outcome(api.call('/v1/venues/v_000000000000/tags', { body }))).toBe('404 VENUE_NOT_FOUND');
    expect(await api.outcome(api.call('/v1/venues/anything/tags', { body }))).toBe('400 INVALID_BODY');
    await api.run(`INSERT INTO venue_overrides VALUES ('${VENUE}', 'delisted', NULL, '2026-12-22')`);
    expect(await vote({ ethernet: 'yes' })).toBe('404 VENUE_NOT_FOUND');
  });

  it('has limits per address, venue and day', async () => {
    for (let i = 0; i < 10; i++) expect(await vote({ ethernet: 'yes' }, i, { ip: '203.0.113.9' })).toBe('201');
    expect(await vote({ ethernet: 'yes' }, 1, { ip: '203.0.113.9' })).toBe('429 SLOW_DOWN');
    for (let i = 10; i < limits.tag_reporters_per_venue_per_day; i++) expect(await vote({ ethernet: 'yes' }, i)).toBe('201');
    expect(await vote({ ethernet: 'yes' }, 99)).toBe('429 VENUE_LIMIT');
    expect(await vote({ ethernet: 'no' }, 1)).toBe('201');
    await api.run(`DELETE FROM tag_votes; UPDATE daily_counters SET n = ${limits.tag_votes_per_day}`);
    expect(await vote({ ethernet: 'yes' })).toBe('429 DAILY_LIMIT');
  });
});

describe('owner requests', () => {
  const update = { request_type: 'update_specs', contact: 'owner@example.com', facts: { access: 'open' }, note: 'See our website.\nThanks' };
  const ask = (body: unknown, options: object = {}) => api.outcome(api.call(`/v1/venues/${VENUE}/owner-request`, { body, ...options }));

  it('saves a request for a person to check, and changes nothing by itself', async () => {
    expect(await ask(update)).toBe('201');
    const [row] = await api.rows('owner_requests');
    expect(row).toMatchObject({
      venue_id: VENUE,
      request_type: 'update_specs',
      contact: 'owner@example.com',
      status: 'pending',
      created_day: today(),
      delete_after: addDays(today(), 90),
    });
    expect(JSON.parse(String(row?.payload_json))).toEqual({ facts: { access: 'open' }, note: 'See our website.\nThanks' });
    expect(await api.rows('venue_overrides')).toEqual([]);
  });

  it('accepts removal and closing without facts, also for a place already removed', async () => {
    await api.run(`INSERT INTO venue_overrides VALUES ('${VENUE}', 'delisted', NULL, '2026-12-22')`);
    expect(await ask({ request_type: 'delist_venue', contact: '+90 555 000 00 00' })).toBe('201');
    expect(await ask({ request_type: 'report_closed', contact: '@deneme' })).toBe('201');
  });

  it.each([
    ['no contact', { request_type: 'delist_venue' }],
    ['a contact that is too short', { ...update, contact: '   a   ' }],
    ['a contact that is too long', { ...update, contact: 'a'.repeat(201) }],
    ['terminal codes in the contact', { ...update, contact: 'a@example.com\u001b[2J' }],
    ['two lines in the contact', { ...update, contact: 'a@example.com\nApproved' }],
    ['text that reverses its direction', { ...update, note: 'abc\u202etxt' }],
    ['a note that is too long', { ...update, note: 'a'.repeat(1001) }],
    ['an unknown type', { ...update, request_type: 'delete_everything' }],
    ['a speed claimed by the owner', { ...update, facts: { down_mbps: 900 } }],
    ['an opinion as a fact', { ...update, facts: { noise_level: 'quiet' } }],
    ['facts with a removal', { ...update, request_type: 'delist_venue' }],
    ['an update with nothing in it', { request_type: 'update_specs', contact: 'owner@example.com' }],
    ['an unknown field', { ...update, status: 'approved' }],
  ])('refuses %s', async (_, body) => {
    expect(await ask(body)).toBe('400 INVALID_BODY');
    expect(await api.rows('owner_requests')).toEqual([]);
  });

  it('has limits per address, venue and day', async () => {
    for (let i = 0; i < 3; i++) expect(await ask(update, { ip: '203.0.113.8' })).toBe('201');
    expect(await ask(update, { ip: '203.0.113.8' })).toBe('429 SLOW_DOWN');
    expect(await ask(update)).toBe('201');
    expect(await ask(update)).toBe('201');
    expect(await ask(update)).toBe('429 VENUE_LIMIT');
    await api.run("UPDATE owner_requests SET status = 'rejected'");
    expect(await ask(update)).toBe('201');
    await api.run(`UPDATE daily_counters SET n = ${limits.owner_requests_per_day}`);
    expect(await ask(update)).toBe('429 DAILY_LIMIT');
  });
});
