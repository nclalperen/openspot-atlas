import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';
import type { Row, RunSql } from '../database.ts';
import { describe as show, handle } from '../owner_requests.ts';
import { rejectTests } from '../reject_tests.ts';

const VENUE = 'v_9f3a1c2e8b40';
const ID = '3f2b8c1e-1111-4222-8333-444455556666';
const OTHER = '3f2b8c1e-1111-4222-8333-444455557777';
const TODAY = '2026-12-22';

let db: DatabaseSync;
let sql: RunSql;
beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../worker-api/migrations/0001_init.sql', import.meta.url), 'utf8'));
  sql = (statements) => statements.map((s) => db.prepare(s).all() as Row[]);
});
const rows = (table: string) => db.prepare(`SELECT * FROM ${table}`).all().map((r) => ({ ...r }));

describe('owner requests', () => {
  const add = (type: string, payload: object = { facts: {}, note: '' }, id = ID, deleteAfter = '2027-03-20') =>
    db
      .prepare('INSERT INTO owner_requests (id, venue_id, request_type, contact, payload_json, created_day, delete_after) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, VENUE, type, 'owner@example.com', JSON.stringify(payload), '2026-12-20', deleteAfter);

  it('lists what is waiting, or says that nothing is', () => {
    assert.equal(handle('list', undefined, sql, TODAY), 'No requests are waiting.');
    add('update_specs', { facts: { access: 'open', quota: 'time_capped', quota_minutes: 90 }, note: 'Hello' });
    const text = handle('list', undefined, sql, TODAY);
    for (const part of [ID, 'Update the information', `#${VENUE}`, 'owner@example.com', 'quota_minutes=90', 'Hello']) assert(text.includes(part), part);
  });

  for (const [type, status] of [['delist_venue', 'delisted'], ['report_closed', 'closed']] as const) {
    it(`approving ${type} makes the place ${status}`, () => {
      add(type);
      handle('approve', ID, sql, TODAY);
      assert.deepEqual(rows('venue_overrides'), [{ venue_id: VENUE, status, owner_reported_json: null, updated_day: TODAY }]);
      assert.equal(handle('list', undefined, sql, TODAY), 'No requests are waiting.');
    });
  }

  it('approving an update publishes the facts and never the note or contact', () => {
    add('update_specs', { facts: { access: 'open' }, note: "Robert'); DROP TABLE venues;--" });
    handle('approve', ID, sql, TODAY);
    assert.deepEqual(rows('venue_overrides'), [{ venue_id: VENUE, status: 'active', owner_reported_json: '{"access":"open"}', updated_day: TODAY }]);
  });

  it('a later removal keeps the facts, and restoring brings the place back with them', () => {
    add('update_specs', { facts: { access: 'open' }, note: '' });
    handle('approve', ID, sql, TODAY);
    add('delist_venue', undefined, OTHER);
    handle('approve', OTHER, sql, TODAY);
    assert.equal(rows('venue_overrides')[0]?.status, 'delisted');
    handle('restore', VENUE, sql, TODAY);
    assert.deepEqual([rows('venue_overrides')[0]?.status, rows('venue_overrides')[0]?.owner_reported_json], ['active', '{"access":"open"}']);
  });

  it('rejecting changes nothing on the map', () => {
    add('delist_venue');
    assert.match(handle('reject', ID, sql, TODAY), /^Rejected/);
    assert.deepEqual(rows('venue_overrides'), []);
    assert.throws(() => handle('approve', ID, sql, TODAY), /Nothing changed/);
    assert.deepEqual(rows('venue_overrides'), []);
  });

  it('deletes the contact 30 days after a decision, and never later than first promised', () => {
    add('delist_venue');
    add('delist_venue', undefined, OTHER, '2026-12-30');
    handle('approve', ID, sql, TODAY);
    handle('reject', OTHER, sql, TODAY);
    assert.deepEqual(rows('owner_requests').map((r) => r.delete_after), ['2027-01-21', '2026-12-30']);
  });

  it('refuses anything that is not a full ID', () => {
    for (const id of [undefined, '', '3f2b', "x' OR '1'='1", `${ID}'`]) assert.throws(() => handle('approve', id, sql, TODAY), /full request ID/);
    assert.throws(() => handle('restore', ID, sql, TODAY), /full venue ID/);
    assert.throws(() => handle('delete', ID, sql, TODAY), /Use:/);
  });

  it('cannot be tricked by control characters in a message', () => {
    const text = show({
      id: ID, venue_id: VENUE, request_type: 'delist_venue', contact: 'a\u001b[2J\u202eb', created_day: TODAY, delete_after: TODAY,
      payload_json: JSON.stringify({ note: 'one\ntwo' }),
    });
    assert(!text.includes('\u001b') && !text.includes('\u202e'));
    assert(text.includes('one / two'));
  });
});

describe('rejecting tests', () => {
  beforeEach(() => {
    const insert = db.prepare(
      `INSERT INTO measurements (venue_id, day, reporter, source, provider, time_bucket, down_mbps, up_mbps, latency_ms, asn)
       VALUES (?, ?, ?, 'web', 'cf_worker', 'weekend', 1, 1, 1, ?)`,
    );
    insert.run(VENUE, '2026-12-20', '0000000000000001', 9121);
    insert.run(VENUE, '2026-12-21', '0000000000000002', 34984);
    insert.run('v_000000000001', '2026-12-21', '0000000000000003', 9121);
  });
  const rejected = () => rows('measurements').filter((r) => r.rejected === 1).length;

  it('only counts until told to apply', () => {
    assert.match(rejectTests({ venue: VENUE }, sql), /^2 test\(s\) at 1 place\(s\), from 2026-12-20 to 2026-12-21\. Nothing changed yet/);
    assert.equal(rejected(), 0);
  });
  it('rejects by venue, day and network, and can undo it', () => {
    rejectTests({ network: '9121', day: '2026-12-21', apply: true }, sql);
    assert.equal(rejected(), 1);
    rejectTests({ venue: VENUE, apply: true }, sql);
    assert.equal(rejected(), 3);
    rejectTests({ day: '2026-12-21', undo: true, apply: true }, sql);
    assert.equal(rejected(), 1);
    assert.equal(rejectTests({ venue: 'v_ffffffffffff' }, sql), 'No tests match.');
  });
  it('refuses to touch every test, or a value in the wrong form', () => {
    assert.throws(() => rejectTests({ apply: true }, sql), /at least one/);
    for (const bad of [{ venue: "x' OR 1=1 --" }, { day: 'today' }, { network: '1 OR 1=1' }]) assert.throws(() => rejectTests({ ...bad, apply: true }, sql), /must be/);
    assert.equal(rejected(), 0);
  });
});
