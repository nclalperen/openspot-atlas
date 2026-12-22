import { execFileSync } from 'node:child_process';

/** Builds exactly what a deployment would upload. This also checks wrangler.jsonc. */
export default function setup() {
  execFileSync('npx', ['wrangler', 'deploy', '--dry-run', '--outdir', 'dist'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
