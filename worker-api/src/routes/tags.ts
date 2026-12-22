import limits from '@shared/config/limits.json';
import type { Env } from '../env';
import { FACT_FIELDS, fields, pattern, readFacts, readJson } from '../guards/body';
import { slowDown } from '../guards/network';
import { REPORTER, addToCounter, checkLimits, findVenue } from '../guards/venue';
import { Problem, invalid } from '../problem';
import { localTime } from '../time';

/** One vote per person and field. A new vote replaces the old one. */
export async function submitTags(request: Request, env: Env, venueId: string): Promise<Response> {
  const body = fields(await readJson(request), ['reporter', 'votes']);
  const reporter = pattern(body, 'reporter', REPORTER);
  const { quota_mb, quota_minutes, ...facts } = readFacts(body.votes, 'votes', FACT_FIELDS);
  // The size of a quota is stored with its kind, so the two always change together.
  const amount = quota_mb ?? quota_minutes;
  if (amount !== undefined) facts.quota = `${facts.quota}:${amount}`;
  const votes = Object.entries(facts);
  if (votes.length === 0) throw invalid('votes is empty');

  await slowDown(env.SUBMIT_LIMIT, request);
  const { day } = localTime(new Date());
  const venue = await findVenue(env.DB, venueId, 'tag_votes', day, reporter);
  if (!venue.listed) throw new Problem('VENUE_NOT_FOUND', 'This place is no longer on the map.');
  checkLimits(venue, limits.tag_reporters_per_venue_per_day, limits.tag_votes_per_day);

  const save = env.DB.prepare(
    `INSERT INTO tag_votes (venue_id, field, reporter, value, day) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT (venue_id, field, reporter) DO UPDATE SET value = excluded.value, day = excluded.day`,
  );
  await env.DB.batch([
    ...votes.map(([field, value]) => save.bind(venue.id, field, reporter, value, day)),
    addToCounter(env.DB, day, 'tag_votes', votes.length),
  ]);
  return Response.json({ status: 'accepted' }, { status: 201 });
}
