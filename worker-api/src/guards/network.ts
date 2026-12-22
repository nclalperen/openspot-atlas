import type { Source } from '@shared/contracts/api_types';
import rules from '@shared/contracts/asn_rules.json';
import { Problem } from '../problem';

/** Limits by IP address. The address is only a key inside Cloudflare's counter; we never keep it. */
export async function slowDown(limiter: RateLimit, request: Request): Promise<void> {
  const { success } = await limiter.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
  if (!success) throw new Problem('SLOW_DOWN', 'Too many requests. Try again in a minute.');
}

export function networkNumber(request: Request): number | null {
  const asn = (request.cf as IncomingRequestCfProperties | undefined)?.asn;
  return typeof asn === 'number' ? asn : null;
}

export function checkNetwork(asn: number | null, source: Source): void {
  if (asn === null) return;
  if (String(asn) in rules.vpn_or_datacenter) {
    throw new Problem('VPN_OR_DATACENTER', 'Turn off your VPN or private relay for the test.');
  }
  // A phone app can check that it is on Wi-Fi, so a cafe's 4G router is fine there. A website cannot.
  if (source === 'web' && String(asn) in rules.mobile) {
    throw new Problem('MOBILE_NETWORK', 'This looks like mobile data, not the Wi-Fi of the place.');
  }
}
