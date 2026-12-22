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
  | 'DAILY_LIMIT';

export interface ApiError {
  error: { code: ApiErrorCode; message: string };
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
  tags: Record<string, [value: string, votes: number]>;
  status: 'active' | 'delisted' | 'closed';
}

export interface MetricsFile {
  version: 1;
  region: string;
  generated_at: string;
  venues: Record<string, VenueScore>;
}
