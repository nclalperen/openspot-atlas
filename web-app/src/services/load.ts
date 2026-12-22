import { DATA_BASE, REGION } from '../config';
import { type Files, type Manifest, type Venue, joinVenues } from './venues';

export interface Atlas {
  manifest: Manifest;
  venues: Venue[];
  datasets: Files['catalog']['datasets'];
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(new URL(path, new URL(DATA_BASE, document.baseURI)), { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** The catalogue is required. Any other layer may be missing without breaking the map. */
export async function loadAtlas(): Promise<Atlas> {
  const manifest = await getJson<Manifest>(`${REGION}.manifest.v1.json`);
  const { catalog, osm, ibb, metrics } = manifest.files;
  if (!catalog) throw new Error('The manifest lists no catalogue');
  const optional = async <T>(file: { path: string } | undefined): Promise<T | null> =>
    file ? getJson<T>(file.path).catch(() => null) : null;

  const [catalogData, osmData, ibbData, metricsData] = await Promise.all([
    getJson<Files['catalog']>(catalog.path),
    optional<NonNullable<Files['osm']>>(osm),
    optional<NonNullable<Files['ibb']>>(ibb),
    optional<NonNullable<Files['metrics']>>(metrics),
  ]);
  return {
    manifest,
    venues: joinVenues({ catalog: catalogData, osm: osmData, ibb: ibbData, metrics: metricsData }),
    datasets: catalogData.datasets,
  };
}

const DAY_MS = 86_400_000;

export const isOutdated = (updatedAt: string, now = Date.now()) => now - Date.parse(updatedAt) > DAY_MS;
