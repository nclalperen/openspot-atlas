import type { ExportPage } from '@shared/contracts/api_types';
import type { Env } from '../env';
import { Problem, invalid } from '../problem';

/** Small enough to stay far below the free plan's 10 ms of CPU time. */
const PAGE_ROWS = 1000;

/** Everything the snapshot job may read. Owner contacts are deliberately absent. */
const TABLES = {
  measurements: {
    key: ['venue_id', 'day', 'reporter'],
    rest: ['time_bucket', 'down_mbps', 'up_mbps', 'latency_ms', 'down_capped', 'up_capped', 'server_code'],
    where: 'rejected = 0',
  },
  tag_votes: { key: ['venue_id', 'field', 'reporter'], rest: ['value', 'day'], where: '1' },
  venue_overrides: { key: ['venue_id'], rest: ['status', 'owner_reported_json'], where: '1' },
} as const;

const digest = (text: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));

async function authorise(request: Request, env: Env): Promise<void> {
  const [given, expected] = await Promise.all([
    digest(request.headers.get('Authorization') ?? ''),
    digest(`Bearer ${env.EXPORT_TOKEN ?? ''}`),
  ]);
  // Comparing digests in constant time reveals neither the token nor its length.
  if (!crypto.subtle.timingSafeEqual(given, expected) || !env.EXPORT_TOKEN) {
    throw new Problem('UNAUTHORIZED', 'A valid token is required.');
  }
}

/** One page of a table. `after` is the `next` value of the page before. */
export async function exportPage(request: Request, env: Env): Promise<Response> {
  await authorise(request, env);
  const query = new URL(request.url).searchParams;
  const name = query.get('table') ?? '';
  if (!Object.hasOwn(TABLES, name)) throw invalid('Unknown table');
  const { key, rest, where } = TABLES[name as keyof typeof TABLES];
  const fields = [...key, ...rest];
  const after = query.get('after')?.split('|') ?? key.map(() => '');
  if (after.length !== key.length) throw invalid('after has the wrong format');

  const rows = await env.DB.prepare(
    `SELECT ${fields.join(', ')} FROM ${name}
     WHERE (${key.join(', ')}) > (${key.map(() => '?').join(', ')}) AND ${where}
     ORDER BY ${key.join(', ')} LIMIT ${PAGE_ROWS}`,
  )
    .bind(...after)
    .raw<(string | number | null)[]>();
  const last = rows.length === PAGE_ROWS ? rows.at(-1) : undefined;
  const page: ExportPage = { fields, rows, next: last ? last.slice(0, key.length).join('|') : null };
  return Response.json(page);
}

/** Only the number, because the snapshot job shows it in a public issue. */
export async function countWaiting(request: Request, env: Env): Promise<Response> {
  await authorise(request, env);
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM owner_requests WHERE status = 'pending'").first<number>('n');
  return Response.json({ owner_requests: n ?? 0 });
}
