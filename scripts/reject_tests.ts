// Takes false speed tests out of the scores.
//
//   node scripts/reject_tests.ts --venue v_9f3a1c2e8b40 --day 2026-12-22
//   node scripts/reject_tests.ts --network 9121 --day 2026-12-22 --apply
//
// Give one or more of --venue, --day and --network. Without --apply it only counts.
// --undo accepts the same tests again. --local uses the test database.
import { parseArgs } from 'node:util';
import { type RunSql, database, run, startedAs } from './database.ts';

export interface Choice {
  venue?: string;
  day?: string;
  network?: string;
  undo?: boolean;
  apply?: boolean;
}

const FILTERS = [
  ['venue', 'venue_id', /^v_[0-9a-f]{12}$/, 'v_ and 12 characters'],
  ['day', 'day', /^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD'],
  ['network', 'asn', /^\d{1,10}$/, 'a network number'],
] as const;

export function where(choice: Choice): string {
  const parts = FILTERS.flatMap(([option, column, shape, hint]) => {
    const value = choice[option];
    if (value === undefined) return [];
    if (!shape.test(value)) throw new Error(`--${option} must be ${hint}`);
    return [option === 'network' ? `${column} = ${value}` : `${column} = '${value}'`];
  });
  // Without this, forgetting the options would reject every test there is.
  if (parts.length === 0) throw new Error('Give at least one of --venue, --day and --network.');
  return `${parts.join(' AND ')} AND rejected = ${choice.undo ? 1 : 0}`;
}

export function rejectTests(choice: Choice, runSql: RunSql): string {
  const condition = where(choice);
  const found = runSql([
    `SELECT COUNT(*) AS tests, COUNT(DISTINCT venue_id) AS venues, MIN(day) AS first, MAX(day) AS last FROM measurements WHERE ${condition}`,
  ])[0]?.[0];
  if (!found?.tests) return 'No tests match.';
  const summary = `${found.tests} test(s) at ${found.venues} place(s), from ${found.first} to ${found.last}`;
  if (!choice.apply) return `${summary}. Nothing changed yet. Add --apply to ${choice.undo ? 'accept' : 'reject'} them.`;
  runSql([`UPDATE measurements SET rejected = ${choice.undo ? 0 : 1} WHERE ${condition}`]);
  return `${choice.undo ? 'Accepted' : 'Rejected'} ${summary}. The map follows with the next Publish run.`;
}

if (startedAs(import.meta.url)) {
  run(() => {
    const { values } = parseArgs({
      options: {
        venue: { type: 'string' },
        day: { type: 'string' },
        network: { type: 'string' },
        undo: { type: 'boolean', default: false },
        apply: { type: 'boolean', default: false },
        local: { type: 'boolean', default: false },
      },
    });
    console.log(rejectTests(values, database(values.local)));
  });
}
