import limits from '@shared/config/limits.json';
import { Problem } from '../problem';

export interface Position {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_008.8;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function haversine(a: Position, b: Position): number {
  const h =
    Math.sin(radians(b.lat - a.lat) / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The position is compared here and then forgotten. */
export function checkLocation(at: Position & { accuracy_m: number }, venue: Position & { radius_m: number }): void {
  if (at.accuracy_m > limits.max_accuracy_m) {
    throw new Problem('LOW_ACCURACY', 'Your location is not precise enough. Move near a window and try again.');
  }
  if (haversine(at, venue) > Math.min(limits.max_distance_m, venue.radius_m + at.accuracy_m)) {
    throw new Problem('TOO_FAR', 'You seem to be too far from this place.');
  }
}
