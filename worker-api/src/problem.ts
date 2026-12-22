import type { ApiError, ApiErrorCode } from '@shared/contracts/api_types';

const STATUS: Record<ApiErrorCode, number> = {
  INVALID_BODY: 400,
  CONSENT_REQUIRED: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  VENUE_NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  VPN_OR_DATACENTER: 422,
  MOBILE_NETWORK: 422,
  LOW_ACCURACY: 422,
  TOO_FAR: 422,
  SLOW_DOWN: 429,
  VENUE_LIMIT: 429,
  DAILY_LIMIT: 429,
  SERVER_ERROR: 500,
  TESTING_OFF: 503,
};

/** A refusal the client can act on. The apps supply their own wording for each code. */
export class Problem extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }

  toResponse(): Response {
    const body: ApiError = { error: { code: this.code, message: this.message } };
    return Response.json(body, { status: STATUS[this.code] });
  }
}

export const invalid = (message: string) => new Problem('INVALID_BODY', message);
