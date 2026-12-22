import type { ExportPage } from '../../shared/contracts/api_types.ts';
import type { Exported, Row, Table } from './build.ts';

/** Columns the scoring relies on. A mismatch stops the run instead of producing wrong scores. */
const FIELDS: Record<Table, readonly string[]> = {
  measurements: [
    'venue_id', 'day', 'reporter', 'time_bucket', 'down_mbps', 'up_mbps', 'latency_ms', 'down_capped', 'up_capped', 'server_code',
  ],
  tag_votes: ['venue_id', 'field', 'reporter', 'value', 'day'],
  venue_overrides: ['venue_id', 'status', 'owner_reported_json'],
};
const MOST_PAGES = 2000;
const WAITS_MS = [2000, 8000];

export interface Api {
  base: string;
  token: string;
  fetch?: typeof fetch;
  waits?: readonly number[];
}

export async function getJson<T>(path: string, { base, token, fetch: get = fetch, waits = WAITS_MS }: Api): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let problem: string;
    try {
      const reply = await get(new URL(path, base), {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(30_000),
      });
      if (reply.ok) return (await reply.json()) as T;
      if (reply.status === 401) throw new Refused('The API refused the token. Check that EXPORT_TOKEN is the same in GitHub and Cloudflare.');
      problem = `HTTP ${reply.status}`;
      if (reply.status < 500 && reply.status !== 429) throw new Refused(`The API answered ${problem} for ${path}`);
    } catch (error) {
      if (error instanceof Refused) throw error;
      problem = error instanceof Error ? error.message : String(error);
    }
    const wait = waits[attempt];
    if (wait === undefined) throw new Error(`The API did not answer: ${problem}`);
    await new Promise((done) => setTimeout(done, wait));
  }
}

/** An answer that will not change by asking again. */
class Refused extends Error {}

async function downloadTable(table: Table, api: Api): Promise<Row[]> {
  const rows: Row[] = [];
  let after: string | null = null;
  for (let page = 0; page < MOST_PAGES; page++) {
    const query = new URLSearchParams({ table, ...(after !== null && { after }) });
    const { fields, rows: values, next } = await getJson<ExportPage>(`/v1/internal/export?${query}`, api);
    const absent = FIELDS[table].filter((f) => !fields.includes(f));
    if (absent.length) throw new Error(`The API no longer sends ${absent.join(', ')} for ${table}`);
    for (const value of values) rows.push(Object.fromEntries(fields.map((f, i) => [f, value[i] ?? null])));
    if (next === null) return rows;
    if (next === after) throw new Error(`The API repeats the same page of ${table}`);
    after = next;
  }
  throw new Error(`${table} has more than ${MOST_PAGES} pages`);
}

export async function downloadAll(api: Api): Promise<Exported> {
  const measurements = await downloadTable('measurements', api);
  const tag_votes = await downloadTable('tag_votes', api);
  const venue_overrides = await downloadTable('venue_overrides', api);
  return { measurements, tag_votes, venue_overrides };
}
