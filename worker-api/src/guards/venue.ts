import { Problem, invalid } from '../problem';

export const VENUE_ID = /^v_[0-9a-f]{12}$/;
export const REPORTER = /^[0-9a-f]{16}$/;

export interface VenueRow {
  id: string;
  lat: number;
  lng: number;
  radius_m: number;
  listed: number;
  at_venue: number;
  in_city: number;
}

/** What each kind of submission counts towards a venue's own limit. */
const AT_VENUE = {
  tests: 'SELECT COUNT(*) FROM measurements m WHERE m.venue_id = v.id AND m.day = ?2 AND m.reporter <> ?3',
  tag_votes: 'SELECT COUNT(DISTINCT t.reporter) FROM tag_votes t WHERE t.venue_id = v.id AND t.day = ?2 AND t.reporter <> ?3',
  owner_requests: "SELECT COUNT(*) FROM owner_requests r WHERE r.venue_id = v.id AND r.status = 'pending' AND ?3 IS NULL",
} as const;
export type Kind = keyof typeof AT_VENUE;

/** Finds a venue, following one alias, together with today's counts. One query. */
export async function findVenue(db: D1Database, id: string, kind: Kind, day: string, reporter: string | null): Promise<VenueRow> {
  if (!VENUE_ID.test(id)) throw invalid('venue_id has the wrong format');
  const row = await db
    .prepare(
      `SELECT v.id, v.lat, v.lng, v.radius_m,
              v.active = 1 AND COALESCE(o.status, 'active') = 'active' AS listed,
              (${AT_VENUE[kind]}) AS at_venue,
              COALESCE((SELECT n FROM daily_counters c WHERE c.day = ?2 AND c.kind = ?4), 0) AS in_city
       FROM venues v LEFT JOIN venue_overrides o ON o.venue_id = v.id
       WHERE v.id = COALESCE((SELECT new_id FROM venue_aliases WHERE old_id = ?1), ?1)`,
    )
    .bind(id, day, reporter, kind)
    .first<VenueRow>();
  if (!row) throw new Problem('VENUE_NOT_FOUND', 'We do not have this place.');
  return row;
}

export function checkLimits(venue: VenueRow, perVenue: number, perDay: number): void {
  if (venue.at_venue >= perVenue) throw new Problem('VENUE_LIMIT', 'This place has reached its limit for now.');
  if (venue.in_city >= perDay) throw new Problem('DAILY_LIMIT', 'We have reached our limit for today. Try again tomorrow.');
}

export const addToCounter = (db: D1Database, day: string, kind: Kind, n: number) =>
  db
    .prepare('INSERT INTO daily_counters (day, kind, n) VALUES (?1, ?2, ?3) ON CONFLICT (day, kind) DO UPDATE SET n = n + excluded.n')
    .bind(day, kind, n);
