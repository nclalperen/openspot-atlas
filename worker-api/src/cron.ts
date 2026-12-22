import limits from '@shared/config/limits.json';
import type { Env } from './env';
import { addDays, localTime } from './time';

/** Deletes everything past its keeping time (SPEC.md section 9.1). */
export async function cleanUp(env: Env, now: Date): Promise<void> {
  const { day } = localTime(now);
  const olderThan = (days: number) => addDays(day, -days);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM measurements WHERE day < ?').bind(olderThan(limits.keep_tests_days)),
    env.DB.prepare('DELETE FROM tag_votes WHERE day < ?').bind(olderThan(limits.keep_votes_days)),
    env.DB.prepare('DELETE FROM owner_requests WHERE delete_after <= ?').bind(day),
    env.DB.prepare('DELETE FROM daily_counters WHERE day < ?').bind(olderThan(limits.keep_counters_days)),
  ]);
}
