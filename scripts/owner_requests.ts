// Handles requests from venue owners.
//
//   node scripts/owner_requests.ts list            requests waiting for you
//   node scripts/owner_requests.ts approve <request ID>
//   node scripts/owner_requests.ts reject <request ID>
//   node scripts/owner_requests.ts restore <venue ID>   puts a removed place back
//
// Before approving, check that the person runs the place: write to the address or account on the
// place's own website. Changes reach the map with the next Publish run.
// Add --local to use the test database that "wrangler dev" creates.
import { parseArgs } from 'node:util';
import endpoints from '../shared/config/endpoints.json' with { type: 'json' };
import limits from '../shared/config/limits.json' with { type: 'json' };
import { type Row, type RunSql, cityToday, database, run, startedAs } from './database.ts';

const REQUEST_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const VENUE_ID = /^v_[0-9a-f]{12}$/;
const TYPES: Record<string, string> = {
  update_specs: 'Update the information',
  delist_venue: 'Remove from the map',
  report_closed: 'The place has closed',
};

export const LIST = `SELECT id, venue_id, request_type, contact, payload_json, created_day, delete_after
  FROM owner_requests WHERE status = 'pending' ORDER BY created_day, id`;

function checked(id: string | undefined, shape: RegExp, what: string): string {
  if (!id || !shape.test(id)) throw new Error(`Give the full ${what} ID, as shown by "list".`);
  return id;
}

const decide = (id: string, status: 'approved' | 'rejected', today: string) =>
  `UPDATE owner_requests SET status = '${status}',
     delete_after = MIN(delete_after, date('${today}', '+${limits.keep_decided_owner_requests_days} days'))
   WHERE id = '${id}' AND status = 'pending' RETURNING venue_id, request_type`;

/** The facts are copied inside the database, so text from strangers never becomes part of a command. */
export function approveSql(requestId: string | undefined, today: string): string[] {
  const id = checked(requestId, REQUEST_ID, 'request');
  return [
    `INSERT INTO venue_overrides (venue_id, status, owner_reported_json, updated_day)
     SELECT venue_id,
            CASE request_type WHEN 'delist_venue' THEN 'delisted' WHEN 'report_closed' THEN 'closed' ELSE 'active' END,
            CASE request_type WHEN 'update_specs' THEN json_extract(payload_json, '$.facts') END,
            '${today}'
     FROM owner_requests WHERE id = '${id}' AND status = 'pending'
     ON CONFLICT (venue_id) DO UPDATE SET status = excluded.status, updated_day = excluded.updated_day,
       owner_reported_json = COALESCE(excluded.owner_reported_json, owner_reported_json)`,
    decide(id, 'approved', today),
  ];
}

export const rejectSql = (requestId: string | undefined, today: string) => [decide(checked(requestId, REQUEST_ID, 'request'), 'rejected', today)];

export const restoreSql = (venueId: string | undefined, today: string) => [
  `UPDATE venue_overrides SET status = 'active', updated_day = '${today}'
   WHERE venue_id = '${checked(venueId, VENUE_ID, 'venue')}' AND status <> 'active' RETURNING venue_id`,
];

/** Drops control characters, which could otherwise change what the terminal shows. */
const safe = (value: unknown) => String(value ?? '').replace(/\n/g, ' / ').replace(/[\p{Cc}\p{Cf}]/gu, '');

export function describe(row: Row): string {
  const { facts = {}, note = '' } = JSON.parse(String(row.payload_json)) as { facts?: object; note?: string };
  const reported = Object.entries(facts).map(([field, value]) => `${field}=${value}`);
  return [
    `${row.id}`,
    `  ${TYPES[String(row.request_type)] ?? row.request_type}, received ${row.created_day}, deleted on ${row.delete_after}`,
    `  Place:   ${endpoints.siteBase}#${row.venue_id}`,
    `  Contact: ${safe(row.contact)}`,
    ...(reported.length ? [`  Facts:   ${safe(reported.join(', '))}`] : []),
    ...(note ? [`  Message: ${safe(note)}`] : []),
  ].join('\n');
}

export function handle(command: string | undefined, id: string | undefined, runSql: RunSql, today: string): string {
  const change = (statements: string[], done: string) => {
    const changed = runSql(statements).at(-1)?.[0];
    if (!changed) throw new Error('Nothing changed: no waiting request or removed place has that ID.');
    return `${done} ${endpoints.siteBase}#${changed.venue_id}\nThe map follows with the next Publish run.`;
  };
  switch (command) {
    case 'list': {
      const waiting = runSql([LIST])[0] ?? [];
      return waiting.length ? waiting.map(describe).join('\n\n') : 'No requests are waiting.';
    }
    case 'approve':
      return change(approveSql(id, today), 'Approved.');
    case 'reject':
      return change(rejectSql(id, today), 'Rejected. Nothing changes for').replace(/\n.*/, '');
    case 'restore':
      return change(restoreSql(id, today), 'Restored.');
    default:
      throw new Error('Use: owner_requests.ts list | approve <request ID> | reject <request ID> | restore <venue ID>');
  }
}

if (startedAs(import.meta.url)) {
  run(() => {
    const { positionals, values } = parseArgs({ allowPositionals: true, options: { local: { type: 'boolean', default: false } } });
    console.log(handle(positionals[0], positionals[1], database(values.local), cityToday()));
  });
}
