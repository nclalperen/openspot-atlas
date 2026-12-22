import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { type Exported, type Row, buildMetrics, communityIds, ownerFacts } from '../src/build.ts';
import { downloadAll } from '../src/download.ts';

const measurement = (venue_id: string, change: Row = {}): Row => ({
  venue_id,
  day: '2026-12-20',
  reporter: 'aaaaaaaaaaaaaaaa',
  time_bucket: 'weekend',
  down_mbps: 50,
  up_mbps: 20,
  latency_ms: 9,
  down_capped: 0,
  up_capped: 1,
  server_code: 'IST',
  ...change,
});
const vote = (venue_id: string): Row => ({ venue_id, field: 'ethernet', reporter: 'aaaaaaaaaaaaaaaa', value: 'yes', day: '2026-12-20' });
const decision = (venue_id: string, status: string, facts: object | null = null): Row => ({
  venue_id,
  status,
  owner_reported_json: facts && JSON.stringify(facts),
});
const build = (data: Partial<Exported>, aliases = {}) =>
  buildMetrics(
    { measurements: [], tag_votes: [], venue_overrides: [], ...data },
    { region: 'istanbul', aliases, today: '2026-12-22', generatedAt: '2026-12-22T12:00:00Z' },
  );

describe('the public file', () => {
  it('is valid and empty before anyone has tested', () =>
    assert.deepEqual(build({}), {
      version: 1, region: 'istanbul', generated_at: '2026-12-22T12:00:00Z', venues: {}, tags: {}, owner_facts: {}, hidden: [],
    }));

  it('never contains reporter IDs or single tests', () => {
    const text = JSON.stringify(build({ measurements: [measurement('v_a')], tag_votes: [vote('v_a')] }));
    assert.doesNotMatch(text, /aaaaaaaa|reporter/);
    assert.match(text, /"up_at_least":true/);
  });

  it('publishes nothing about a hidden venue except that it is hidden', () => {
    for (const status of ['delisted', 'closed']) {
      const metrics = build({
        measurements: [measurement('v_a'), measurement('v_b')],
        tag_votes: [vote('v_a')],
        venue_overrides: [decision('v_a', status, { access: 'open' })],
      });
      assert.deepEqual([metrics.hidden, Object.keys(metrics.venues), metrics.tags, metrics.owner_facts], [['v_a'], ['v_b'], {}, {}]);
    }
  });

  it('hides a venue nobody has tested', () => assert.deepEqual(build({ venue_overrides: [decision('v_a', 'delisted')] }).hidden, ['v_a']));

  it('moves tests, votes and decisions to a replaced ID', () => {
    const data = { measurements: [measurement('v_old'), measurement('v_new', { day: '2026-12-21' })], tag_votes: [vote('v_old')] };
    const metrics = build(data, { v_old: 'v_new' });
    assert.equal(metrics.venues.v_new?.tests, 2);
    assert.deepEqual(metrics.tags, { v_new: { ethernet: ['yes', 1] } });
    assert.deepEqual(build({ ...data, venue_overrides: [decision('v_old', 'delisted')] }, { v_old: 'v_new' }).hidden, ['v_new']);
  });

  it('lets only known owner facts through', () => {
    assert.deepEqual(ownerFacts('{"access":"open","noise_level":"quiet","power_outlets":"<b>","quota":"time_capped","quota_minutes":90,"note":"x"}'), {
      access: 'open', quota: 'time_capped', quota_minutes: 90,
    });
    assert.deepEqual(ownerFacts('{"quota":"unlimited","quota_mb":500}'), { quota: 'unlimited' });
    assert.deepEqual([ownerFacts(null), ownerFacts('{}')], [{}, {}]);
  });

  it('asks the pipeline to keep every venue with tests, votes or a decision', () =>
    assert.deepEqual(
      communityIds({ measurements: [measurement('v_c'), measurement('v_a')], tag_votes: [vote('v_a')], venue_overrides: [decision('v_b', 'closed')] }),
      ['v_a', 'v_b', 'v_c'],
    ));
});

describe('downloading', () => {
  const fields = {
    measurements: Object.keys(measurement('')),
    tag_votes: Object.keys(vote('')),
    venue_overrides: ['venue_id', 'status', 'owner_reported_json'],
  };
  const server = (answers: (table: keyof typeof fields, after: string | null, call: number) => Response) => {
    let calls = 0;
    const get = async (url: string | URL | Request) => {
      const query = new URL(String(url)).searchParams;
      return answers(query.get('table') as keyof typeof fields, query.get('after'), ++calls);
    };
    return { api: { base: 'http://api.test', token: 't', fetch: get as typeof fetch, waits: [0, 0] }, calls: () => calls };
  };
  const page = (table: keyof typeof fields, rows: unknown[] = [], next: string | null = null) => Response.json({ fields: fields[table], rows, next });

  it('follows every page and tries again after a hiccup', async () => {
    const { api } = server((table, after, call) => {
      if (call === 1) return new Response('', { status: 503 });
      if (table !== 'measurements') return page(table);
      return after ? page(table, [['v_b']]) : page(table, [['v_a']], 'v_a|x|y');
    });
    assert.deepEqual((await downloadAll(api)).measurements.map((r) => r.venue_id), ['v_a', 'v_b']);
  });
  it('gives up after 3 failures, so the last published scores stay up', async () => {
    const { api, calls } = server(() => new Response('', { status: 500 }));
    await assert.rejects(downloadAll(api), /did not answer: HTTP 500/);
    assert.equal(calls(), 3);
  });
  it('explains a wrong token at once', async () => {
    const { api, calls } = server(() => new Response('', { status: 401 }));
    await assert.rejects(downloadAll(api), /EXPORT_TOKEN/);
    assert.equal(calls(), 1);
  });
  it('stops when a column is gone or a page repeats', async () => {
    await assert.rejects(downloadAll(server(() => Response.json({ fields: ['venue_id'], rows: [], next: null })).api), /no longer sends/);
    await assert.rejects(downloadAll(server((table) => page(table, [], 'same')).api), /repeats/);
  });
});
