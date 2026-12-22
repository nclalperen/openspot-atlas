// Turns the database into the public scores file, in two steps around the pipeline:
//
//   node src/main.ts fetch --work work                       (needs EXPORT_TOKEN)
//   node src/main.ts score --work work --data ../pipeline/dist
//
// The work folder holds single tests. It must never be published, cached or attached to a run.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import endpoints from '../../shared/config/endpoints.json' with { type: 'json' };
import { type Exported, buildMetrics, communityIds } from './build.ts';
import { type Api, downloadAll, getJson } from './download.ts';

const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const EXPORT_FILE = 'export.json';

function api(base: string | undefined): Api {
  const address = base ?? endpoints.apiBase;
  const token = process.env.EXPORT_TOKEN;
  if (!address) throw new Error('apiBase is not set in shared/config/endpoints.json');
  if (!token) throw new Error('EXPORT_TOKEN is not set');
  return { base: address, token };
}

async function fetchStep(work: string, source: Api) {
  const data = await downloadAll(source);
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, EXPORT_FILE), JSON.stringify(data));
  writeFileSync(join(work, 'community-ids.json'), JSON.stringify(communityIds(data)));
  console.log(`Downloaded ${data.measurements.length} tests, ${data.tag_votes.length} votes, ${data.venue_overrides.length} owner decisions`);
}

function scoreStep(work: string, dataFolder: string, region: string, now = new Date()) {
  const manifestPath = join(dataFolder, `${region}.manifest.v1.json`);
  const manifest = readJson(manifestPath);
  const { aliases } = readJson(join(dataFolder, `${region}.state.v1.json`));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: manifest.timezone }).format(now);
  const metrics = buildMetrics(readJson(join(work, EXPORT_FILE)) as Exported, {
    region,
    aliases,
    today,
    generatedAt: `${now.toISOString().slice(0, 19)}Z`,
  });
  const path = `${region}.metrics.v1.json`;
  const text = JSON.stringify(metrics);
  writeFileSync(join(dataFolder, path), text);
  const venues = Object.keys(metrics.venues).length;
  manifest.files.metrics = { path, gzip_kb: Math.round(gzipSync(text).length / 1024), venues };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Scored ${venues} places. Left out at their owner's request or closed: ${metrics.hidden.length}`);
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    work: { type: 'string', default: 'work' },
    data: { type: 'string', default: '../pipeline/dist' },
    region: { type: 'string', default: 'istanbul' },
    api: { type: 'string' },
  },
});
try {
  if (positionals[0] === 'fetch') await fetchStep(values.work, api(values.api));
  else if (positionals[0] === 'score') scoreStep(values.work, values.data, values.region);
  else if (positionals[0] === 'waiting') {
    console.log((await getJson<{ owner_requests: number }>('/v1/internal/waiting', api(values.api))).owner_requests);
  } else throw new Error('Use: main.ts fetch | score | waiting');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
