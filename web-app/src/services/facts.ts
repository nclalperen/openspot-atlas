import type { Facts } from '@shared/contracts/api_types';
import enums from '@shared/contracts/enums.json';
import type { Translator } from '../i18n';
import { type MessageKey, en } from '../i18n/en';

export const OWNER_FIELDS = ['access', 'quota', 'power_outlets', 'laptop_policy', 'ethernet'] as const;
export type OwnerField = (typeof OWNER_FIELDS)[number];

/** What an owner can choose. "unknown" is not an answer. */
export const FACT_VALUES: Record<OwnerField, readonly string[]> = {
  access: enums.access.filter((v) => v !== 'unknown'),
  quota: enums.quota.filter((v) => v !== 'unknown'),
  power_outlets: enums.tags.power_outlets,
  laptop_policy: enums.tags.laptop_policy,
  ethernet: enums.tags.ethernet,
};

export const valueKey = (field: OwnerField, value: string) => `${field}_${value}` as MessageKey;

/** Label and value of each fact, skipping any this version of the app has no words for. */
export function listFacts(facts: Facts, { t }: Pick<Translator, 't'>): [label: string, value: string][] {
  return OWNER_FIELDS.flatMap((field) => {
    const value = facts[field];
    if (value === undefined || !(valueKey(field, value) in en)) return [];
    const size =
      (value === 'data_capped' && facts.quota_mb && t('quotaMegabytes', { n: facts.quota_mb })) ||
      (value === 'time_capped' && facts.quota_minutes && t('quotaMinutes', { n: facts.quota_minutes }));
    return [[t(`fact_${field}`), size ? `${t(valueKey(field, value))}: ${size}` : t(valueKey(field, value))]];
  });
}
