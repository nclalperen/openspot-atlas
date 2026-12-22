import type { Facts, MetricsFile, VenueScore } from '@shared/contracts/api_types';
import enums from '@shared/contracts/enums.json';
import { fold } from './text';
import type { Bounds, Point } from './geo';

export const CATEGORIES = [
  'cafe',
  'library',
  'coworking',
  'university',
  'bookstore',
  'mall',
  'ikea',
  'municipal_wifi',
  'other_public',
] as const;
export type Category = (typeof CATEGORIES)[number];
export type WifiHint = 'free' | 'customers' | 'paid' | 'available';
export type Layer = 'overture' | 'osm' | 'ibb';

export interface Venue extends Point {
  id: string;
  name: string;
  category: Category;
  layer: Layer;
  district: string | null;
  wifi: WifiHint | null;
  /** Names of the datasets a record came from. */
  datasets: readonly string[];
  missingSince: string | null;
  score: VenueScore | null;
  ownerFacts: Facts | null;
  foldedName: string;
  foldedDistrict: string;
}

export interface Manifest {
  version: number;
  region: string;
  name: string;
  launch_area: { name: string; bbox: Bounds };
  release: string;
  updated_at: string;
  files: Partial<Record<'catalog' | 'osm' | 'ibb' | 'metrics', { path: string }>>;
}

export interface CatalogFile {
  catalog_id: string;
  categories: string[];
  datasets: { name: string; licence: string; venues: number }[];
  missing_since: Record<string, string>;
  venues: [id: string, name: string, lat: number, lng: number, category: number, datasetMask: number][];
}

export interface OsmFile {
  catalog_id: string;
  districts: string[];
  district_codes: string;
  district_of: string;
  categories: string[];
  wifi: Record<string, WifiHint>;
  venues: [
    id: string,
    name: string,
    lat: number,
    lng: number,
    category: number,
    wifi: WifiHint | null,
    district: number | null,
  ][];
}

export interface IbbFile {
  venues: [id: string, name: string, lat: number, lng: number][];
}

export interface Files {
  catalog: CatalogFile;
  osm: OsmFile | null;
  ibb: IbbFile | null;
  metrics: MetricsFile | null;
}

const known = new Set<string>(CATEGORIES);
const toCategory = (name: string | undefined): Category =>
  name !== undefined && known.has(name) ? (name as Category) : 'other_public';

/** Joins the separately licensed files by venue ID. This happens only in the browser. */
export function joinVenues({ catalog, osm, ibb, metrics }: Files): Venue[] {
  const reported = (id: string) => ({ score: metrics?.venues[id] ?? null, ownerFacts: metrics?.owner_facts[id] ?? null });
  const hidden = new Set(metrics?.hidden);
  const foldedDistricts = osm?.districts.map(fold) ?? [];
  const districtAt = (index: number | null) => ({
    district: (index !== null && osm?.districts[index]) || null,
    foldedDistrict: (index !== null && foldedDistricts[index]) || '',
  });
  const base = { district: null, foldedDistrict: '', wifi: null, datasets: [], missingSince: null } as const;

  // district_of has one character per catalogue venue, so it only fits the list it was built from.
  const codes = osm?.catalog_id === catalog.catalog_id ? osm.district_of : '';
  const codeIndex = new Map([...(osm?.district_codes ?? '')].map((c, i) => [c, i]));

  const venues: Venue[] = catalog.venues.map(([id, name, lat, lng, category, mask], i) => ({
    id,
    name,
    lat,
    lng,
    category: toCategory(catalog.categories[category]),
    layer: 'overture',
    ...districtAt(codeIndex.get(codes.charAt(i)) ?? null),
    wifi: osm?.wifi[id] ?? null,
    datasets: catalog.datasets.filter((_, bit) => (mask >> bit) & 1).map((d) => d.name),
    missingSince: catalog.missing_since[id] ?? null,
    ...reported(id),
    foldedName: fold(name),
  }));
  for (const [id, name, lat, lng, category, wifi, district] of osm?.venues ?? []) {
    venues.push({
      ...base,
      id,
      name,
      lat,
      lng,
      category: toCategory(osm?.categories[category]),
      layer: 'osm',
      ...districtAt(district),
      wifi,
      ...reported(id),
      foldedName: fold(name),
    });
  }
  for (const [id, name, lat, lng] of ibb?.venues ?? []) {
    venues.push({ ...base, id, name, lat, lng, category: 'municipal_wifi', layer: 'ibb', ...reported(id), foldedName: fold(name) });
  }
  return hidden.size ? venues.filter((v) => !hidden.has(v.id)) : venues;
}

export type Band = 'fast' | 'good' | 'basic' | 'slow';

export function speedBand(down: number, up: number): Band {
  const band = enums.speed_bands.find((b) => down >= b.min_down && up >= b.min_up);
  return (band?.id ?? 'slow') as Band;
}
