export interface Env {
  DB: D1Database;
  SUBMIT_LIMIT: RateLimit;
  OWNER_LIMIT: RateLimit;
  SPEED_TEST_ENABLED: string;
  /** Unset means the export is closed to everyone. */
  EXPORT_TOKEN?: string;
  /** One extra web origin, for local development only. */
  DEV_ORIGIN?: string;
}
