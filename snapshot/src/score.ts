// Turns single tests and votes into what the map shows. Pure functions; see SPEC.md section 6.1.
import type { Confidence, TimeBucket, VenueScore } from '../../shared/contracts/api_types.ts';

const HALF_LIFE_DAYS = 35;
export const KEEP_DAYS = 180;
const FRESH_DAYS = 90;
const TESTS_FOR_SLOW_MOMENTS = 4;
const TESTS_FOR_BUCKET = 2;
const DAY_MS = 86_400_000;

export interface Test {
  /** The ID the test was sent with. It differs from today's when the source replaced the venue. */
  sentTo: string;
  day: string;
  reporter: string;
  bucket: TimeBucket;
  down: number;
  up: number;
  latency: number;
  downCapped: boolean;
  upCapped: boolean;
  server: string | null;
}

export interface Vote {
  field: string;
  value: string;
  day: string;
}

/** Whole days between two calendar days. A test from just after midnight counts as today. */
export const ageInDays = (day: string, today: string) => Math.max(0, Math.round((Date.parse(today) - Date.parse(day)) / DAY_MS));

export const weight = (ageDays: number) => 2 ** (-ageDays / HALF_LIFE_DAYS);

/** The first item, by value, at which the running weight reaches the given share of the total. */
export function weightedPercentile<T>(items: readonly T[], share: number, valueOf: (item: T) => number, weightOf: (item: T) => number): T {
  const sorted = items.toSorted((a, b) => valueOf(a) - valueOf(b));
  const total = sorted.reduce((sum, item) => sum + weightOf(item), 0);
  let running = 0;
  for (const item of sorted) {
    running += weightOf(item);
    // The tolerance only absorbs rounding in the sum.
    if (running >= share * total - total * 1e-9) return item;
  }
  throw new Error('weightedPercentile needs at least one item');
}

/**
 * Distinct people, counted within one calendar month because reporter IDs change every month.
 * They also differ between venue IDs, so a replaced ID is counted apart instead of adding to the new one.
 */
export function countPeople(tests: readonly Pick<Test, 'day' | 'reporter' | 'sentTo'>[]): number {
  const groups = Map.groupBy(tests, (t) => `${t.day.slice(0, 7)} ${t.sentTo}`);
  return Math.max(0, ...[...groups.values()].map((group) => new Set(group.map((t) => t.reporter)).size));
}

function confidence(totalWeight: number, people: number, newest: number): Confidence {
  if (totalWeight >= 4 && people >= 2 && newest <= 30) return 'high';
  if (totalWeight >= 1.5 && people >= 2 && newest <= 60) return 'medium';
  return 'low';
}

const tenth = (n: number) => Math.round(n * 10) / 10;

/** Null when a venue has no test recent enough to say anything. */
export function scoreVenue(allTests: readonly Test[], today: string): VenueScore | null {
  const age = (t: Test) => ageInDays(t.day, today);
  const tests = allTests.filter((t) => age(t) <= KEEP_DAYS);
  if (tests.length === 0) return null;
  const weightOf = (t: Test) => weight(age(t));
  const middle = (group: readonly Test[], valueOf: (t: Test) => number, share = 0.5) => weightedPercentile(group, share, valueOf, weightOf);

  const newest = Math.min(...tests.map(age));
  const people = countPeople(tests);
  const down = middle(tests, (t) => t.down);
  const up = middle(tests, (t) => t.up);
  const latency = middle(tests, (t) => t.latency);
  const buckets: VenueScore['buckets'] = {};
  for (const [bucket, group] of Map.groupBy(tests, (t) => t.bucket)) {
    if (group.length < TESTS_FOR_BUCKET) continue;
    buckets[bucket] = {
      down: tenth(middle(group, (t) => t.down).down),
      up: tenth(middle(group, (t) => t.up).up),
      tests: group.length,
    };
  }
  return {
    tier: newest <= FRESH_DAYS ? 'tested' : 'stale',
    confidence: confidence(
      tests.reduce((sum, t) => sum + weightOf(t), 0),
      people,
      newest,
    ),
    tests: tests.length,
    people,
    last_day: tests.map((t) => t.day).reduce((a, b) => (a > b ? a : b)),
    down: tenth(down.down),
    up: tenth(up.up),
    ...(tests.length >= TESTS_FOR_SLOW_MOMENTS && { up_p25: tenth(middle(tests, (t) => t.up, 0.25).up) }),
    latency: tenth(latency.latency),
    server: latency.server,
    down_at_least: down.downCapped,
    up_at_least: up.upCapped,
    buckets,
  };
}

/** The most common value and how many gave it. Null on a tie, because then we do not know. */
export function mostCommon(values: readonly string[]): [value: string, votes: number] | null {
  const counts = [...Map.groupBy(values, (v) => v)].map(([value, same]) => [value, same.length] as [string, number]);
  counts.sort((a, b) => b[1] - a[1]);
  const [first, second] = counts;
  return first && first[1] !== second?.[1] ? first : null;
}

const AMOUNT_FIELD: Record<string, string> = { data_capped: 'quota_mb', time_capped: 'quota_minutes' };

export function tallyVotes(votes: readonly Vote[], today: string): Record<string, [value: string, votes: number]> {
  const result: Record<string, [string, number]> = {};
  const recent = votes.filter((v) => ageInDays(v.day, today) <= KEEP_DAYS);
  for (const [field, group] of [...Map.groupBy(recent, (v) => v.field)].sort(([a], [b]) => (a < b ? -1 : 1))) {
    // A quota is stored with its size, as in "data_capped:500". People may agree on the kind but not the size.
    const parts = group.map((v) => v.value.split(':') as [string, string?]);
    const winner = mostCommon(parts.map(([kind]) => kind));
    if (!winner) continue;
    result[field] = winner;
    const amount = mostCommon(parts.flatMap(([kind, size]) => (kind === winner[0] && size ? [size] : [])));
    const amountField = AMOUNT_FIELD[winner[0]];
    if (amount && amountField) result[amountField] = amount;
  }
  return result;
}
