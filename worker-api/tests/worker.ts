import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { MeasurementRequest } from '@shared/contracts/api_types';
import { Miniflare, type V4MiniflareOptions, convertV4MiniflareOptions } from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export const VENUE = 'v_9f3a1c2e8b40';
export const TOKEN = 'test-token';
/** Türk Telekom, a home and business provider. */
export const HOME = 9121;
export const PAGES = 'https://nclalperen.github.io';

type Reply = { status: number; headers: Headers; json: () => Promise<any>; text: () => Promise<string> };
interface Options {
  method?: string;
  body?: unknown;
  raw?: string;
  asn?: number | null;
  ip?: string;
  headers?: Record<string, string>;
}

/** Runs the bundled Worker with the bindings from wrangler.jsonc and an empty database. */
export async function startWorker(vars: Record<string, string> = {}) {
  const { workerOptions } = unstable_getMiniflareWorkerOptions(at('../wrangler.jsonc'));
  const options = {
    ...workerOptions,
    bindings: { SPEED_TEST_ENABLED: 'true', EXPORT_TOKEN: TOKEN, ...vars },
    modules: [{ type: 'ESModule', path: at('../dist/index.js') }],
  } as unknown as V4MiniflareOptions;
  const flare = new Miniflare(convertV4MiniflareOptions(options));
  const db = await flare.getD1Database('DB');
  const run = (sql: string) => db.batch(sql.replace(/--[^\n]*/g, '').split(';').filter((s) => s.trim()).map((s) => db.prepare(s)));
  await run(readFileSync(at('../migrations/0001_init.sql'), 'utf8'));
  await run(`INSERT INTO venues (id, lat, lng, radius_m) VALUES ('${VENUE}', 40.9903, 29.0275, 65)`);

  let visitor = 0;
  const call = async (path: string, { method = 'POST', body, raw, asn = HOME, ip, headers }: Options = {}) =>
    (await flare.dispatchFetch(`http://api.test${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        // A new visitor each time, so tests do not trip the rate limit by accident.
        'CF-Connecting-IP': ip ?? `198.51.100.${++visitor % 250}:${visitor}`,
        ...headers,
      },
      body: method === 'GET' || method === 'OPTIONS' ? undefined : (raw ?? JSON.stringify(body)),
      cf: asn === null ? {} : { asn },
    } as object)) as unknown as Reply;

  return {
    db,
    run,
    call,
    stop: () => flare.dispose(),
    /** Status and error code of a refusal, or just the status. */
    outcome: async (reply: Promise<Reply>) => {
      const { status, json } = await reply.then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
      return json?.error ? `${status} ${json.error.code}` : String(status);
    },
    cron: async (time: Date) => {
      const worker = (await flare.getWorker()) as unknown as { scheduled(o: object): Promise<{ outcome: string }> };
      return worker.scheduled({ scheduledTime: time, cron: '41 1 * * *' });
    },
    rows: async (table: string) => (await db.prepare(`SELECT * FROM ${table}`).all()).results as Record<string, unknown>[],
  };
}
export type Running = Awaited<ReturnType<typeof startWorker>>;

export const reporter = (n: number) => n.toString(16).padStart(16, '0');

export const good: MeasurementRequest = {
  venue_id: VENUE,
  source: 'web',
  provider: 'cf_worker',
  reporter: reporter(1),
  location: { lat: 40.9903, lng: 29.0275, accuracy_m: 18.5 },
  down_mbps: 42.6,
  up_mbps: 14.8,
  latency_ms: 9.4,
  down_capped: false,
  up_capped: false,
  server_code: 'IST',
  consent_version: 1,
};
