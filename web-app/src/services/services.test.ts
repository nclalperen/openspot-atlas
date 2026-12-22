import type { MetricsFile, VenueScore } from '@shared/contracts/api_types';
import vectors from '@shared/contracts/test_vectors.json';
import enums from '@shared/contracts/enums.json';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyFilters, countTested, matchDistricts, sortForList, startFilters } from './filter';
import { boundsOf, haversine, inside } from './geo';
import { isOutdated, loadAtlas } from './load';
import { fold } from './text';
import { CATEGORIES, type CatalogFile, type Files, type OsmFile, joinVenues, speedBand } from './venues';

const score = (change: Partial<VenueScore> = {}): VenueScore => ({
  tier: 'tested',
  confidence: 'medium',
  tests: 4,
  people: 2,
  last_day: '2026-12-18',
  down: 40,
  up: 12,
  latency: 9,
  server: 'IST',
  down_at_least: false,
  up_at_least: false,
  buckets: {},
  ...change,
});

const catalog: CatalogFile = {
  catalog_id: 'abc',
  categories: [...CATEGORIES],
  datasets: [
    { name: 'Foursquare', licence: 'Apache-2.0', venues: 1 },
    { name: 'meta', licence: 'CDLA-Permissive-2.0', venues: 2 },
  ],
  missing_since: { v_2: '2026-11-18.0' },
  venues: [
    ['v_1', 'IŞIK Kafe', 40.99, 29.03, 0, 3],
    ['v_2', 'Halk Kütüphanesi', 41.02, 29.02, 1, 2],
    ['v_3', 'Büyük AVM', 40.98, 29.05, 5, 2],
  ],
};
const osm: OsmFile = {
  catalog_id: 'abc',
  districts: ['Kadıköy', 'Üsküdar'],
  district_codes: '01',
  district_of: '01.',
  categories: [...CATEGORIES],
  wifi: { v_1: 'free' },
  venues: [['v_4', 'Haritadaki Kafe', 40.97, 29.04, 0, null, 0]],
};
const files = (change: Partial<Files> = {}): Files => ({ catalog, osm, ibb: null, metrics: null, ...change });
const metrics = (venues: Record<string, VenueScore>, rest: Partial<MetricsFile> = {}): MetricsFile => ({
  version: 1,
  region: 'istanbul',
  generated_at: '2026-12-22T00:00:00Z',
  venues,
  tags: {},
  owner_facts: {},
  hidden: [],
  ...rest,
});
const ids = (venues: { id: string }[]) => venues.map((v) => v.id);

describe('shared contracts', () => {
  it('folds text exactly like the pipeline', () => {
    for (const [text, expected] of vectors.fold) expect(fold(text ?? '')).toBe(expected);
  });
  it('measures distance like the pipeline', () => {
    const [a, b] = [vectors.haversine.a, vectors.haversine.b].map(([lat = 0, lng = 0]) => ({ lat, lng }));
    expect(haversine(a!, b!)).toBeCloseTo(vectors.haversine.metres, 1);
  });
  it('knows every category', () => expect([...CATEGORIES]).toEqual(enums.category));
});

describe('joinVenues', () => {
  it('adds districts, Wi-Fi hints and OSM-only places by ID', () => {
    const venues = joinVenues(files());
    expect(venues.map((v) => v.district)).toEqual(['Kadıköy', 'Üsküdar', null, 'Kadıköy']);
    expect(venues[0]).toMatchObject({ wifi: 'free', datasets: ['Foursquare', 'meta'], missingSince: null });
    expect(venues[1]).toMatchObject({ missingSince: '2026-11-18.0', category: 'library' });
    expect(venues[3]).toMatchObject({ layer: 'osm', datasets: [] });
  });
  it('ignores districts made for a different catalogue', () => {
    const venues = joinVenues(files({ osm: { ...osm, catalog_id: 'other' } }));
    expect(venues.slice(0, 3).map((v) => v.district)).toEqual([null, null, null]);
  });
  it('works with the catalogue alone', () => expect(joinVenues(files({ osm: null }))).toHaveLength(3));
  it('hides removed and closed places, whether or not anyone tested them', () => {
    const venues = joinVenues(files({ metrics: metrics({ v_1: score() }, { hidden: ['v_1', 'v_4'] }) }));
    expect(ids(venues)).toEqual(['v_2', 'v_3']);
  });
  it('adds facts from the owner', () => {
    const venues = joinVenues(files({ metrics: metrics({}, { owner_facts: { v_2: { access: 'open' } } }) }));
    expect(venues.map((v) => v.ownerFacts)).toEqual([null, { access: 'open' }, null, null]);
  });
});

describe('speedBand', () => {
  it.each([
    [50, 15, 'fast'],
    [200, 14.9, 'good'],
    [20, 8, 'good'],
    [100, 3, 'basic'],
    [100, 2.9, 'slow'],
    [7.9, 50, 'slow'],
  ])('%d down and %d up is %s', (down, up, band) => expect(speedBand(down, up)).toBe(band));
});

describe('filters', () => {
  const venues = joinVenues(files({ metrics: metrics({ v_1: score(), v_2: score({ down: 100, up: 4 }) }) }));
  const all = { ...startFilters(), categories: new Set(CATEGORIES) };

  it('starts without malls', () => expect(ids(applyFilters(venues, startFilters()))).toEqual(['v_1', 'v_2', 'v_4']));
  it.each([
    ['kadikoy', ['v_1', 'v_4']],
    ['KADIKÖY', ['v_1', 'v_4']],
    ['işik', ['v_1']],
    ['uskudar kutup', ['v_2']],
    ['  ', ['v_1', 'v_2', 'v_3', 'v_4']],
    ['yok böyle yer', []],
  ])('search "%s"', (query, expected) => expect(ids(applyFilters(venues, { ...all, query }))).toEqual(expected));
  it('needs a measured speed when a minimum is set', () => {
    expect(ids(applyFilters(venues, { ...all, minUp: 5 }))).toEqual(['v_1']);
    expect(ids(applyFilters(venues, { ...all, minDown: 50 }))).toEqual(['v_2']);
    expect(ids(applyFilters(venues, { ...all, testedOnly: true }))).toEqual(['v_1', 'v_2']);
  });
  it('lists tested venues first, then the nearest', () =>
    expect(ids(sortForList(venues, { lat: 40.98, lng: 29.05 }))).toEqual(['v_1', 'v_2', 'v_3', 'v_4']));
  it('counts tested venues inside an area', () => {
    expect(countTested(venues)).toBe(2);
    expect(countTested(venues, [29, 40.9, 29.1, 41])).toBe(1);
  });
  it('suggests districts', () => {
    expect(matchDistricts(venues, 'kadik')).toEqual(['Kadıköy']);
    expect(matchDistricts(venues, 'ka')).toEqual([]);
  });
  it('filters 20,000 venues within the 100 ms budget', () => {
    const many = Array.from({ length: 20_000 }, (_, i) => ({ ...venues[i % venues.length]!, id: `v_${i}` }));
    const began = performance.now();
    sortForList(applyFilters(many, { ...all, query: 'kadikoy' }), { lat: 41, lng: 29 });
    expect(performance.now() - began).toBeLessThan(100);
  });
});

it('finds the box around points', () => {
  const box = boundsOf([{ lat: 41, lng: 29 }, { lat: 40.9, lng: 29.1 }]);
  expect(box).toEqual([29, 40.9, 29.1, 41]);
  expect(inside(box!, { lat: 40.95, lng: 29.05 })).toBe(true);
  expect(boundsOf([])).toBeNull();
});

describe('loading', () => {
  afterEach(() => vi.unstubAllGlobals());
  const serve = (found: Record<string, unknown>) =>
    vi.stubGlobal('fetch', async (url: URL) => {
      const body = found[url.pathname.split('/').pop() ?? ''];
      return body === undefined ? new Response('', { status: 404 }) : Response.json(body);
    });
  const manifest = {
    region: 'istanbul',
    files: { catalog: { path: 'c.json' }, osm: { path: 'o.json' } },
  };

  it('keeps working when an optional layer is missing', async () => {
    serve({ 'istanbul.manifest.v1.json': manifest, 'c.json': catalog });
    expect((await loadAtlas()).venues).toHaveLength(3);
  });
  it('fails when the catalogue is missing', async () => {
    serve({ 'istanbul.manifest.v1.json': manifest });
    await expect(loadAtlas()).rejects.toThrow('HTTP 404');
  });
  it('warns after 24 hours', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    expect(isOutdated('2026-12-21T12:00:01Z', now)).toBe(false);
    expect(isOutdated('2026-12-21T11:59:59Z', now)).toBe(true);
  });
});
