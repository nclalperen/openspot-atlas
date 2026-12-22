import type { ApiError, ApiErrorCode, OwnerRequest } from '@shared/contracts/api_types';

export type Outcome = 'sent' | ApiErrorCode | 'other';

/** Never throws, so the form can always say what happened. */
export async function sendOwnerRequest(base: string, venueId: string, request: OwnerRequest): Promise<Outcome> {
  try {
    const reply = await fetch(new URL(`/v1/venues/${venueId}/owner-request`, base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(20_000),
    });
    if (reply.ok) return 'sent';
    return ((await reply.json()) as ApiError).error.code;
  } catch {
    return 'other';
  }
}
