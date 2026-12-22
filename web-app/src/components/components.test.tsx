import type { VenueScore } from '@shared/contracts/api_types';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { type Language, LanguageProvider, makeTranslator, startLanguage } from '../i18n';
import { en } from '../i18n/en';
import { tr } from '../i18n/tr';
import { pinName } from '../map/pins';
import type { Venue } from '../services/venues';
import { VenuePanel } from './VenuePanel';

afterEach(cleanup);

const venue: Venue = {
  id: 'v_000000000001',
  name: 'Deneme Kafe',
  lat: 40.98,
  lng: 29.05,
  category: 'cafe',
  layer: 'overture',
  district: 'Kadıköy',
  wifi: null,
  datasets: ['Overture', 'meta'],
  missingSince: null,
  score: null,
  foldedName: 'deneme kafe',
  foldedDistrict: 'kadikoy',
};
const score: VenueScore = {
  tier: 'tested',
  confidence: 'low',
  tests: 1,
  people: 1,
  last_day: '2026-12-18',
  down: 100,
  up: 12.4,
  latency: 9.4,
  server: 'IST',
  down_at_least: true,
  up_at_least: false,
  buckets: {},
  tags: {},
  status: 'active',
};
const show = (v: Venue, language: Language = 'en') =>
  render(
    <LanguageProvider initial={language}>
      <VenuePanel venue={v} me={null} onBack={() => {}} />
    </LanguageProvider>,
  ).container.textContent ?? '';

describe('venue panel', () => {
  it('never shows a speed for an untested venue', () => {
    const text = show(venue);
    expect(text).toContain('No one has tested this place yet.');
    expect(text).not.toContain('Mbps');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Deneme Kafe' }));
  });
  it('shows measured speeds and says when a test was capped', () => {
    const text = show({ ...venue, score });
    expect(text).toContain('at least 100 Mbps');
    expect(text).toContain('12.4 Mbps');
    expect(text).toContain('Tested by one person');
  });
  it('formats numbers and dates in Turkish', () => {
    const text = show({ ...venue, score: { ...score, tier: 'stale' } }, 'tr');
    expect(text).toContain('12,4 Mbps');
    expect(text).toContain('18 Ara 2026');
    expect(text).toContain('Yeniden ölçülmeli');
  });
  it('says when a venue has left the source data', () =>
    expect(show({ ...venue, missingSince: '2026-11-18.0' })).toContain('It may have closed.'));
});

describe('pins', () => {
  it('uses numbers as well as colour for tested venues', () => {
    expect(pinName(venue)).toBe('pin:cafe');
    expect(pinName({ ...venue, score })).toBe('speed:good:100:12');
    expect(pinName({ ...venue, score: { ...score, tier: 'stale' } })).toBe('speed-stale:good:100:12');
  });
});

describe('languages', () => {
  const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  it('has the same messages and placeholders in both', () => {
    expect(Object.keys(tr).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(tr[key].trim(), key).not.toBe('');
      expect(placeholders(tr[key]), key).toEqual(placeholders(en[key]));
    }
  });
  it('follows the browser unless the visitor chose', () => {
    expect(startLanguage(null, ['de-DE', 'tr-TR', 'en'])).toBe('tr');
    expect(startLanguage(null, ['de-DE'])).toBe('en');
    expect(startLanguage('en', ['tr-TR'])).toBe('en');
  });
  it('counts', () => {
    expect(makeTranslator('en').count('tests', 1)).toBe('1 test');
    expect(makeTranslator('en').count('inView', 2049)).toContain('2,049 places');
    expect(makeTranslator('tr').count('inView', 2049)).toContain('2.049 mekân');
    expect(makeTranslator('tr').distance(1240)).toBe('1,2 km');
  });
});
