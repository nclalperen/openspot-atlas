import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import vectors from '../../shared/contracts/test_vectors.json' with { type: 'json' };
import { type Test, ageInDays, countPeople, mostCommon, scoreVenue, tallyVotes, weight, weightedPercentile } from '../src/score.ts';

const TODAY = '2026-12-22';
const ago = (days: number) => new Date(Date.parse(TODAY) - days * 86_400_000).toISOString().slice(0, 10);
const test = (age: number, change: Partial<Test> = {}): Test => ({
  sentTo: 'v_a',
  day: ago(age),
  reporter: 'r1',
  bucket: 'weekday_pm',
  down: 50,
  up: 20,
  latency: 10,
  downCapped: false,
  upCapped: false,
  server: 'IST',
  ...change,
});
const score = (tests: Test[]) => {
  const result = scoreVenue(tests, TODAY);
  assert(result);
  return result;
};

describe('the vector in SPEC.md', () => {
  const { ages_days, down, up, expected } = vectors.scoring;
  const tests = ages_days.map((age, i) => test(age, { down: down[i], up: up[i], reporter: `r${i}` }));
  it('gives the documented total weight', () => {
    const total = ages_days.reduce((sum, age) => sum + weight(age), 0);
    assert.equal(total.toFixed(6), String(expected.total_weight));
  });
  it('gives the documented percentiles', () => {
    const s = score(tests);
    assert.deepEqual([s.down, s.up, s.up_p25], [expected.down_p50, expected.up_p50, expected.up_p25]);
  });
  it('does not depend on the order of the tests', () => assert.deepEqual(score(tests.toReversed()), score(tests)));
});

describe('weighted percentile', () => {
  const pick = (values: number[], share: number) => weightedPercentile(values, share, (v) => v, () => 1);
  it('takes a value that was measured, never one in between', () => {
    assert.equal(pick([1, 9], 0.5), 1);
    assert.equal(pick([9, 5, 1], 0.5), 5);
    assert.equal(pick([4, 3, 2, 1], 0.25), 1);
    assert.equal(pick([7], 0.25), 7);
  });
  it('reaches the last item despite rounding', () => assert.equal(pick(Array(10).fill(0.1).concat(3), 1), 3));
});

describe('scoring a venue', () => {
  it('returns nothing without a test', () => assert.equal(scoreVenue([], TODAY), null));

  for (const { age, tier } of vectors.tiers) {
    it(`is ${tier ?? 'untested'} when the newest test is ${age} days old`, () => assert.equal(scoreVenue([test(age)], TODAY)?.tier ?? null, tier));
  }

  it('ignores tests over 180 days old next to newer ones', () => {
    const s = score([test(10, { down: 10 }), test(181, { down: 900 }), test(200, { down: 900 })]);
    assert.deepEqual([s.tests, s.down, s.last_day], [1, 10, ago(10)]);
  });

  it('counts a test from just after midnight as today', () => assert.equal(ageInDays('2026-12-23', TODAY), 0));

  it('says "at least" only when the chosen value was capped', () => {
    assert.equal(score([test(0, { down: 210, downCapped: true })]).down_at_least, true);
    const mixed = score([test(0, { down: 210, downCapped: true }), test(0, { down: 40 }), test(0, { down: 30 })]);
    assert.deepEqual([mixed.down, mixed.down_at_least, mixed.up_at_least], [40, false, false]);
    assert.equal(score([test(0, { up: 90, upCapped: true })]).up_at_least, true);
  });

  it('shows slower moments from 4 tests, and part-of-week speeds from 2', () => {
    const three = [test(0, { up: 5 }), test(0, { up: 9 }), test(0, { up: 12, bucket: 'weekend' })];
    assert.equal('up_p25' in score(three), false);
    assert.deepEqual(score(three).buckets, { weekday_pm: { down: 50, up: 5, tests: 2 } });
    assert.equal(score([...three, test(0, { up: 7 })]).up_p25, 5);
  });

  it('names the server that belongs to the latency shown', () => {
    const s = score([test(0, { latency: 9, server: 'IST' }), test(0, { latency: 60, server: 'FRA' }), test(0, { latency: 70, server: 'FRA' })]);
    assert.deepEqual([s.latency, s.server], [60, 'FRA']);
  });

  it('rounds to one decimal', () => assert.equal(score([test(0, { down: 42.649 })]).down, 42.6));
});

describe('people', () => {
  const by = (day: string, reporter: string, sentTo = 'v_a') => ({ day, reporter, sentTo });
  it('counts one person testing in two months as one', () =>
    assert.equal(countPeople([by('2026-11-30', 'nov-id'), by('2026-12-01', 'dec-id')]), 1));
  it('counts distinct people within the best month', () =>
    assert.equal(countPeople([by('2026-11-01', 'a'), by('2026-11-02', 'b'), by('2026-11-02', 'a'), by('2026-12-01', 'c')]), 2));
  it('does not count someone twice because the venue ID was replaced', () =>
    assert.equal(countPeople([by('2026-12-01', 'x', 'v_old'), by('2026-12-02', 'y', 'v_new')]), 1));
});

describe('confidence', () => {
  const level = (ages: number[], people: number) => score(ages.map((a, i) => test(a, { reporter: `r${i % people}`, day: ago(a) }))).confidence;
  it('is high with weight 4, two people and a test within 30 days', () => {
    assert.equal(level([0, 0, 0, 0], 2), 'high');
    assert.equal(level([0, 0, 0, 1], 2), 'medium'); // weight just below 4
    assert.equal(level([0, 0, 0, 0], 1), 'low');
    assert.equal(level(Array(8).fill(30), 2), 'high');
    assert.equal(level(Array(8).fill(31), 2), 'medium');
  });
  it('is medium with weight 1.5, two people and a test within 60 days', () => {
    assert.equal(level([0, 0], 2), 'medium');
    assert.equal(level([0], 1), 'low');
    assert.equal(level(Array(8).fill(60), 2), 'medium');
    assert.equal(level(Array(8).fill(61), 2), 'low');
  });
});

describe('votes', () => {
  const vote = (field: string, value: string, age = 0) => ({ field, value, day: ago(age) });
  it('shows the most common answer, and nothing on a tie', () => {
    assert.deepEqual(mostCommon(['many', 'few', 'many']), ['many', 2]);
    assert.equal(mostCommon(['many', 'few']), null);
    assert.equal(mostCommon([]), null);
    assert.deepEqual(tallyVotes([vote('ethernet', 'yes'), vote('noise_level', 'quiet'), vote('noise_level', 'loud')], TODAY), { ethernet: ['yes', 1] });
  });
  it('ignores votes over 180 days old', () => {
    const votes = [vote('ethernet', 'yes', 181), vote('ethernet', 'yes', 181), vote('ethernet', 'no', 180)];
    assert.deepEqual(tallyVotes(votes, TODAY), { ethernet: ['no', 1] });
  });
  it('agrees on the kind of quota even when people disagree on its size', () => {
    const votes = ['data_capped:500', 'data_capped:1000', 'unlimited'].map((v) => vote('quota', v));
    assert.deepEqual(tallyVotes(votes, TODAY), { quota: ['data_capped', 2] });
    assert.deepEqual(tallyVotes([...votes, vote('quota', 'data_capped:500')], TODAY), { quota: ['data_capped', 3], quota_mb: ['500', 2] });
    assert.deepEqual(tallyVotes([vote('quota', 'time_capped:90')], TODAY), { quota: ['time_capped', 1], quota_minutes: ['90', 1] });
  });
});
