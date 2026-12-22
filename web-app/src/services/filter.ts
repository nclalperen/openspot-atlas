import { fold } from './text';
import { type Bounds, type Point, haversine, inside } from './geo';
import type { Category, Venue } from './venues';

export const DEFAULT_CATEGORIES: readonly Category[] = ['cafe', 'library', 'coworking', 'university'];
export const UPLOAD_STEPS = [0, 5, 10, 20, 50] as const;
export const DOWNLOAD_STEPS = [0, 15, 50, 100] as const;
/** From this many tested venues in the launch area, the map starts with untested ones hidden. */
export const ENOUGH_TESTED = 30;

export interface Filters {
  query: string;
  categories: ReadonlySet<Category>;
  minUp: number;
  minDown: number;
  testedOnly: boolean;
}

export const startFilters = (testedOnly = false): Filters => ({
  query: '',
  categories: new Set(DEFAULT_CATEGORIES),
  minUp: 0,
  minDown: 0,
  testedOnly,
});

export function countTested(venues: readonly Venue[], area?: Bounds): number {
  return venues.reduce((n, v) => n + (v.score && (!area || inside(area, v)) ? 1 : 0), 0);
}

export function applyFilters(venues: readonly Venue[], filters: Filters): Venue[] {
  const words = fold(filters.query).split(' ').filter(Boolean);
  const needsScore = filters.testedOnly || filters.minUp > 0 || filters.minDown > 0;
  return venues.filter((v) => {
    if (!filters.categories.has(v.category)) return false;
    if (needsScore && (!v.score || v.score.up < filters.minUp || v.score.down < filters.minDown)) return false;
    return words.every((w) => v.foldedName.includes(w) || v.foldedDistrict.includes(w));
  });
}

/** Tested venues first, then the nearest. */
export function sortForList(venues: readonly Venue[], from: Point): Venue[] {
  return venues
    .map((venue) => ({ venue, rank: venue.score ? 0 : 1, distance: haversine(from, venue) }))
    .sort((a, b) => a.rank - b.rank || a.distance - b.distance || (a.venue.id < b.venue.id ? -1 : 1))
    .map((e) => e.venue);
}

/** Districts whose name contains the query, for the "go to district" shortcut. */
export function matchDistricts(venues: readonly Venue[], query: string): string[] {
  const text = fold(query);
  if (text.length < 3) return [];
  const found = new Set<string>();
  for (const v of venues) if (v.district && v.foldedDistrict.includes(text)) found.add(v.district);
  return [...found].sort((a, b) => a.localeCompare(b, 'tr')).slice(0, 3);
}
