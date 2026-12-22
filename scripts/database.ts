// Runs SQL on the database through Wrangler, with the maintainer's own Cloudflare login.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import limits from '../shared/config/limits.json' with { type: 'json' };

const WORKER = fileURLToPath(new URL('../worker-api', import.meta.url));
const DATABASE = 'openspot-atlas';

export type Row = Record<string, string | number | null>;
/** Results of each statement, in order. */
export type RunSql = (statements: string[]) => Row[][];

export function database(local: boolean): RunSql {
  return (statements) => {
    const wrangler = fileURLToPath(new URL('../worker-api/node_modules/wrangler/bin/wrangler.js', import.meta.url));
    const args = ['d1', 'execute', DATABASE, local ? '--local' : '--remote', '--yes', '--json', '--command', statements.join(';\n')];
    const output = execFileSync(process.execPath, [wrangler, ...args], {
      cwd: WORKER,
      encoding: 'utf8',
      env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    return (JSON.parse(output) as { results: Row[] }[]).map((r) => r.results);
  };
}

/** Today's date where the venues are, as the API stores it. */
export const cityToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: limits.timezone }).format(now);

/** Whether this file was started directly, and not imported by a test. */
export const startedAs = (url: string) => process.argv[1] === fileURLToPath(url);

export function run(main: () => void): void {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
