import limits from '@shared/config/limits.json';
import type { Facts } from '@shared/contracts/api_types';
import enums from '@shared/contracts/enums.json';
import { invalid } from '../problem';

export type Fields = Record<string, unknown>;

const FACT_VALUES: Record<string, readonly string[]> = {
  access: enums.access,
  quota: enums.quota,
  ...enums.tags,
};
export const FACT_FIELDS = Object.keys(FACT_VALUES);

/** Reads at most the allowed size, whatever the Content-Length header claims. */
export async function readJson(request: Request): Promise<unknown> {
  // Browsers must ask permission (CORS) before sending this type from another site.
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get('Content-Type') ?? '')) throw invalid('Send JSON');
  const reader = request.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined;
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limits.max_body_bytes) {
        await reader?.cancel();
        break;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    if (size <= limits.max_body_bytes) return JSON.parse(text + decoder.decode());
  } catch {
    throw invalid('Not valid JSON');
  }
  throw invalid('Body is too large');
}

/** An object with no fields beyond the allowed ones. */
export function fields(value: unknown, allowed: readonly string[], name = 'body'): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid(`${name} must be an object`);
  if (Object.keys(value).some((k) => !allowed.includes(k))) throw invalid(`${name} has an unknown field`);
  return value as Fields;
}

export function number(source: Fields, key: string, min: number, max: number): number {
  const value = source[key];
  if (typeof value !== 'number' || !(value >= min && value <= max)) throw invalid(`${key} is out of range`);
  return value;
}

export function integer(source: Fields, key: string, [min, max]: readonly number[]): number {
  const value = number(source, key, min ?? 0, max ?? 0);
  if (!Number.isInteger(value)) throw invalid(`${key} must be a whole number`);
  return value;
}

export function flag(source: Fields, key: string): boolean {
  const value = source[key];
  if (typeof value !== 'boolean') throw invalid(`${key} must be true or false`);
  return value;
}

export function choice<T extends string>(source: Fields, key: string, allowed: readonly T[]): T {
  const value = source[key];
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) throw invalid(`${key} is not allowed`);
  return value as T;
}

export function pattern(source: Fields, key: string, shape: RegExp): string {
  const value = source[key];
  if (typeof value !== 'string' || !shape.test(value)) throw invalid(`${key} has the wrong format`);
  return value;
}

/** Trimmed text without control characters or invisible direction marks. Only notes may have line breaks. */
export function plainText(source: Fields, key: string, min: number, max: number, lines: 'one line' | 'many lines'): string {
  const value = typeof source[key] === 'string' ? source[key].trim() : null;
  if (value === null || value.length < min || value.length > max) throw invalid(`${key} has the wrong length`);
  if (lines === 'one line' && value.includes('\n')) throw invalid(`${key} must be one line`);
  if (/[^\P{Cc}\n]|[\u2028-\u202E\u2066-\u2069]|\p{Cs}/u.test(value)) throw invalid(`${key} has invisible characters`);
  return value;
}

/** Reported facts. "unknown" is refused: leave a field out instead. */
export function readFacts(value: unknown, name: string, allowed: readonly string[]): Facts {
  const source = fields(value, [...allowed, 'quota_mb', 'quota_minutes'], name);
  const facts: Record<string, string | number> = {};
  for (const key of allowed) {
    if (source[key] === undefined) continue;
    facts[key] = choice(source, key, (FACT_VALUES[key] ?? []).filter((v) => v !== 'unknown'));
  }
  for (const [key, kind] of [['quota_mb', 'data_capped'], ['quota_minutes', 'time_capped']] as const) {
    if (facts.quota === kind) facts[key] = integer(source, key, limits[key]);
    else if (source[key] !== undefined) throw invalid(`${key} needs quota ${kind}`);
  }
  return facts as Facts;
}
