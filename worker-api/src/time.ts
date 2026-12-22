import limits from '@shared/config/limits.json';
import type { TimeBucket } from '@shared/contracts/api_types';

const DAY_MS = 86_400_000;
const SNAPSHOT_EVERY_HOURS = 6;
/** Matches the schedule in .github/workflows/publish.yml. */
export const SNAPSHOT_MINUTE = 23;

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: limits.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

/** The city's calendar day and part of the week. Nothing finer is ever stored. */
export function localTime(now: Date): { day: string; bucket: TimeBucket } {
  const part = Object.fromEntries(clock.formatToParts(now).map((p) => [p.type, p.value]));
  const hour = Number(part.hour);
  const weekend = part.weekday === 'Sat' || part.weekday === 'Sun';
  return {
    day: `${part.year}-${part.month}-${part.day}`,
    bucket: weekend ? 'weekend' : hour >= 6 && hour < 13 ? 'weekday_am' : 'weekday_pm',
  };
}

export const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** When the next scheduled snapshot starts. */
export function nextSnapshot(now: Date): string {
  const next = new Date(now);
  next.setUTCHours(Math.floor(now.getUTCHours() / SNAPSHOT_EVERY_HOURS) * SNAPSHOT_EVERY_HOURS, SNAPSHOT_MINUTE, 0, 0);
  if (next <= now) next.setUTCHours(next.getUTCHours() + SNAPSHOT_EVERY_HOURS);
  return next.toISOString().replace('.000Z', 'Z');
}
