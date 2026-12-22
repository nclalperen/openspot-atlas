// Shapes shared by the web app and the API. See SPEC.md sections 5 and 6.2.

export type Source = 'web' | 'android_manual' | 'android_bg';
export type Provider = 'cf_worker' | 'mlab_ndt7';
export type Tier = 'tested' | 'stale' | 'untested';
export type Confidence = 'high' | 'medium' | 'low';
export type TimeBucket = 'weekday_am' | 'weekday_pm' | 'weekend';

export interface MeasurementRequest {
  venue_id: string;
  source: Source;
  provider: Provider;
  reporter: string;
  /** Required for manual tests. Must be absent for `android_bg`. */
  location?: { lat: number; lng: number; accuracy_m: number };
  down_mbps: number;
  up_mbps: number;
  latency_ms: number;
  down_capped: boolean;
  up_capped: boolean;
  server_code: string | null;
  consent_version: number;
}

export interface MeasurementAccepted {
  status: 'accepted';
  visible_after: string;
}

/** What visitors and owners can report. Values are listed in enums.json. */
export interface Facts {
  access?: string;
  quota?: string;
  /** Only with `data_capped`. */
  quota_mb?: number;
  /** Only with `time_capped`. */
  quota_minutes?: number;
  power_outlets?: string;
  noise_level?: string;
  seating_comfort?: string;
  laptop_policy?: string;
  ethernet?: string;
  ssh_blocked?: string;
  vpn_blocked?: string;
  git_blocked?: string;
}

export interface TagVotesRequest {
  reporter: string;
  votes: Facts;
}

export type OwnerRequestType = 'update_specs' | 'delist_venue' | 'report_closed';

export interface OwnerRequest {
  request_type: OwnerRequestType;
  contact: string;
  /** Only with `update_specs`. */
  facts?: Facts;
  note?: string;
}

export interface Health {
  status: 'ok';
  version: string;
  testing: boolean;
}

export type ApiErrorCode =
  | 'INVALID_BODY'
  | 'CONSENT_REQUIRED'
  | 'SLOW_DOWN'
  | 'VPN_OR_DATACENTER'
  | 'MOBILE_NETWORK'
  | 'VENUE_NOT_FOUND'
  | 'LOW_ACCURACY'
  | 'TOO_FAR'
  | 'VENUE_LIMIT'
  | 'DAILY_LIMIT'
  | 'TESTING_OFF'
  | 'UNAUTHORIZED'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'SERVER_ERROR';

export interface ApiError {
  error: { code: ApiErrorCode; message: string };
}

/** One page of a table, for the snapshot job. */
export interface ExportPage {
  fields: string[];
  rows: (string | number | null)[][];
  next: string | null;
}

export interface BucketScore {
  down: number;
  up: number;
  tests: number;
}

export interface VenueScore {
  tier: Tier;
  confidence: Confidence;
  tests: number;
  people: number;
  last_day: string;
  down: number;
  up: number;
  up_p25?: number;
  latency: number;
  server: string | null;
  down_at_least: boolean;
  up_at_least: boolean;
  buckets: Partial<Record<TimeBucket, BucketScore>>;
}

export interface MetricsFile {
  version: 1;
  region: string;
  generated_at: string;
  /** Places with a test in the last 180 days. */
  venues: Record<string, VenueScore>;
  /** Most common visitor answers, with the number of people who gave them. */
  tags: Record<string, Record<string, [value: string, votes: number]>>;
  /** Facts from owners. Always shown as "Reported by the owner". */
  owner_facts: Record<string, Facts>;
  /** Places removed at the owner's request or closed. The map leaves them out. */
  hidden: string[];
}
