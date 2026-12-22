import limits from '@shared/config/limits.json';
import type { MeasurementAccepted, Provider, Source } from '@shared/contracts/api_types';
import type { Env } from '../env';
import { choice, fields, flag, number, pattern, readJson } from '../guards/body';
import { checkLocation } from '../guards/location';
import { checkNetwork, networkNumber, slowDown } from '../guards/network';
import { REPORTER, VENUE_ID, addToCounter, checkLimits, findVenue } from '../guards/venue';
import { Problem, invalid } from '../problem';
import { localTime, nextSnapshot } from '../time';

const SOURCES: readonly Source[] = ['web', 'android_manual', 'android_bg'];
const PROVIDERS: readonly Provider[] = ['cf_worker', 'mlab_ndt7'];
const FIELDS = [
  'venue_id',
  'source',
  'provider',
  'reporter',
  'location',
  'down_mbps',
  'up_mbps',
  'latency_ms',
  'down_capped',
  'up_capped',
  'server_code',
  'consent_version',
];
const hundredths = (n: number) => Math.round(n * 100) / 100;

function read(value: unknown) {
  const body = fields(value, FIELDS);
  const source = choice(body, 'source', SOURCES);
  // The collector checks its position on the phone and must not send it.
  if ((source === 'android_bg') !== (body.location === undefined)) throw invalid('location does not fit the source');
  const at = body.location === undefined ? null : fields(body.location, ['lat', 'lng', 'accuracy_m'], 'location');
  return {
    venueId: pattern(body, 'venue_id', VENUE_ID),
    source,
    provider: choice(body, 'provider', PROVIDERS),
    reporter: pattern(body, 'reporter', REPORTER),
    location: at && {
      lat: number(at, 'lat', -90, 90),
      lng: number(at, 'lng', -180, 180),
      accuracy_m: number(at, 'accuracy_m', 0, 1e7),
    },
    down: hundredths(number(body, 'down_mbps', 0.01, 5000)),
    up: hundredths(number(body, 'up_mbps', 0.01, 5000)),
    latency: hundredths(number(body, 'latency_ms', 0.5, 10_000)),
    downCapped: flag(body, 'down_capped'),
    upCapped: flag(body, 'up_capped'),
    server: body.server_code === null ? null : pattern(body, 'server_code', /^[A-Z]{3}$/),
    consent: number(body, 'consent_version', 0, 1e6),
  };
}

/** The checks run in the order of the table in SPEC.md section 5.4. */
export async function submitMeasurement(request: Request, env: Env): Promise<Response> {
  if (env.SPEED_TEST_ENABLED !== 'true') throw new Problem('TESTING_OFF', 'Speed tests are switched off for now.');
  const test = read(await readJson(request));
  if (test.consent !== limits.consent_version) throw new Problem('CONSENT_REQUIRED', 'Please read and accept the current terms.');
  await slowDown(env.SUBMIT_LIMIT, request);
  const asn = networkNumber(request);
  checkNetwork(asn, test.source);

  const now = new Date();
  const { day, bucket } = localTime(now);
  const venue = await findVenue(env.DB, test.venueId, 'tests', day, test.reporter);
  if (!venue.listed) throw new Problem('VENUE_NOT_FOUND', 'This place is no longer on the map.');
  if (test.location) checkLocation(test.location, venue);
  checkLimits(venue, limits.tests_per_venue_per_day, limits.tests_per_day);

  await env.DB.batch([
    // A second test on the same day replaces the first, but a rejected one stays rejected.
    env.DB.prepare(
      `INSERT INTO measurements (venue_id, day, reporter, source, provider, time_bucket, down_mbps, up_mbps,
                                 latency_ms, down_capped, up_capped, server_code, asn)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
       ON CONFLICT (venue_id, day, reporter) DO UPDATE SET
         source = excluded.source, provider = excluded.provider, time_bucket = excluded.time_bucket,
         down_mbps = excluded.down_mbps, up_mbps = excluded.up_mbps, latency_ms = excluded.latency_ms,
         down_capped = excluded.down_capped, up_capped = excluded.up_capped,
         server_code = excluded.server_code, asn = excluded.asn`,
    ).bind(
      venue.id,
      day,
      test.reporter,
      test.source,
      test.provider,
      bucket,
      test.down,
      test.up,
      test.latency,
      Number(test.downCapped),
      Number(test.upCapped),
      test.server,
      asn,
    ),
    addToCounter(env.DB, day, 'tests', 1),
  ]);
  const reply: MeasurementAccepted = { status: 'accepted', visible_after: nextSnapshot(now) };
  return Response.json(reply, { status: 201 });
}
