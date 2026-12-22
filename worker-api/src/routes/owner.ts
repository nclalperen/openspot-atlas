import limits from '@shared/config/limits.json';
import type { OwnerRequestType } from '@shared/contracts/api_types';
import enums from '@shared/contracts/enums.json';
import type { Env } from '../env';
import { choice, fields, plainText, readFacts, readJson } from '../guards/body';
import { slowDown } from '../guards/network';
import { addToCounter, checkLimits, findVenue } from '../guards/venue';
import { invalid } from '../problem';
import { addDays, localTime } from '../time';

function read(value: unknown) {
  const body = fields(value, ['request_type', 'contact', 'facts', 'note']);
  const type = choice(body, 'request_type', enums.owner_request as OwnerRequestType[]);
  const [shortest = 0, longest = 0] = limits.contact_length;
  const contact = plainText(body, 'contact', shortest, longest, 'one line');
  const note = body.note === undefined ? '' : plainText(body, 'note', 0, limits.note_length, 'many lines');
  if (type !== 'update_specs' && body.facts !== undefined) throw invalid('facts only fit update_specs');
  const facts = readFacts(body.facts ?? {}, 'facts', enums.owner_fields);
  if (type === 'update_specs' && Object.keys(facts).length === 0 && note === '') throw invalid('Nothing to update');
  return { type, contact, payload: { facts, note } };
}

/** Saves a request for the maintainer to check by hand. Nothing changes on the map until they approve it. */
export async function submitOwnerRequest(request: Request, env: Env, venueId: string): Promise<Response> {
  const { type, contact, payload } = read(await readJson(request));
  await slowDown(env.OWNER_LIMIT, request);
  const { day } = localTime(new Date());
  const venue = await findVenue(env.DB, venueId, 'owner_requests', day, null);
  checkLimits(venue, limits.owner_requests_waiting_per_venue, limits.owner_requests_per_day);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO owner_requests (id, venue_id, request_type, contact, payload_json, created_day, delete_after)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    ).bind(
      crypto.randomUUID(),
      venue.id,
      type,
      contact,
      JSON.stringify(payload),
      day,
      addDays(day, limits.keep_owner_requests_days),
    ),
    addToCounter(env.DB, day, 'owner_requests', 1),
  ]);
  return Response.json({ status: 'received' }, { status: 201 });
}
