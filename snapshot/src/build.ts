import type { Facts, MetricsFile, TimeBucket } from '../../shared/contracts/api_types.ts';
import enums from '../../shared/contracts/enums.json' with { type: 'json' };
import { type Test, type Vote, scoreVenue, tallyVotes } from './score.ts';

export type Row = Record<string, string | number | null>;
export type Table = 'measurements' | 'tag_votes' | 'venue_overrides';
export type Exported = Record<Table, Row[]>;

const FACT_VALUES: Record<string, readonly string[]> = { access: enums.access, quota: enums.quota, ...enums.tags };

/** Lets only known facts with known values through, because this file is public. */
export function ownerFacts(json: unknown): Facts {
  const source = (typeof json === 'string' ? JSON.parse(json) : null) as Record<string, unknown> | null;
  const facts: Record<string, string | number> = {};
  for (const field of enums.owner_fields) {
    const value = source?.[field];
    if (typeof value === 'string' && FACT_VALUES[field]?.includes(value)) facts[field] = value;
  }
  for (const [field, kind] of [['quota_mb', 'data_capped'], ['quota_minutes', 'time_capped']] as const) {
    const value = source?.[field];
    if (facts.quota === kind && Number.isInteger(value)) facts[field] = value as number;
  }
  return facts as Facts;
}

const toTest = (r: Row): Test => ({
  sentTo: String(r.venue_id),
  day: String(r.day),
  reporter: String(r.reporter),
  bucket: r.time_bucket as TimeBucket,
  down: Number(r.down_mbps),
  up: Number(r.up_mbps),
  latency: Number(r.latency_ms),
  downCapped: r.down_capped === 1,
  upCapped: r.up_capped === 1,
  server: r.server_code === null ? null : String(r.server_code),
});
const toVote = (r: Row): Vote => ({ field: String(r.field), value: String(r.value), day: String(r.day) });

export interface Options {
  region: string;
  /** Replaced venue IDs, old to new. */
  aliases: Record<string, string>;
  today: string;
  generatedAt: string;
}

export function buildMetrics(data: Exported, { region, aliases, today, generatedAt }: Options): MetricsFile {
  const current = (r: Row) => aliases[String(r.venue_id)] ?? String(r.venue_id);
  const hidden = new Set(data.venue_overrides.filter((r) => r.status !== 'active').map(current));
  const byVenue = (rows: Row[]) =>
    [...Map.groupBy(rows, current)].filter(([id]) => !hidden.has(id)).sort(([a], [b]) => (a < b ? -1 : 1));

  const metrics: MetricsFile = { version: 1, region, generated_at: generatedAt, venues: {}, tags: {}, owner_facts: {}, hidden: [...hidden].sort() };
  for (const [id, rows] of byVenue(data.measurements)) {
    const score = scoreVenue(rows.map(toTest), today);
    if (score) metrics.venues[id] = score;
  }
  for (const [id, rows] of byVenue(data.tag_votes)) {
    const tags = tallyVotes(rows.map(toVote), today);
    if (Object.keys(tags).length) metrics.tags[id] = tags;
  }
  for (const [id, rows] of byVenue(data.venue_overrides)) {
    const facts = ownerFacts(rows.at(-1)?.owner_reported_json);
    if (Object.keys(facts).length) metrics.owner_facts[id] = facts;
  }
  return metrics;
}

/** Venues the pipeline must keep even when the source drops them. */
export const communityIds = (data: Exported) => [...new Set(Object.values(data).flatMap((rows) => rows.map((r) => String(r.venue_id))))].sort();
