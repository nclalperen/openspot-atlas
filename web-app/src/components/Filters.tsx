import { useId } from 'react';
import { useI18n } from '../i18n';
import { CATEGORY_ICONS } from '../map/icons';
import { DOWNLOAD_STEPS, type Filters as FilterState, UPLOAD_STEPS } from '../services/filter';
import type { Category } from '../services/venues';
import { Icon } from './Icon';

interface Props {
  filters: FilterState;
  /** Only categories that have at least one venue. */
  categories: readonly Category[];
  /** Speed filters stay hidden until there is a speed to filter on. */
  hasSpeeds: boolean;
  onChange: (change: Partial<FilterState>) => void;
}

export function Filters({ filters, categories, hasSpeeds, onChange }: Props) {
  const { t, number } = useI18n();
  const id = useId();
  const toggle = (category: Category) => {
    const next = new Set(filters.categories);
    if (!next.delete(category)) next.add(category);
    onChange({ categories: next });
  };
  const steps = (key: 'minUp' | 'minDown', options: readonly number[], label: string) => (
    <div className="flex-1">
      <label htmlFor={`${id}-${key}`} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <select
        id={`${id}-${key}`}
        className="field"
        value={filters[key]}
        onChange={(e) => onChange({ [key]: Number(e.target.value) })}
      >
        {options.map((n) => (
          <option key={n} value={n}>
            {n === 0 ? t('filterAny') : `${number(n)} Mbps`}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="space-y-3 border-b border-slate-200 py-3 *:px-4">
      {hasSpeeds && (
        <>
          <div className="flex gap-3">
            {steps('minUp', UPLOAD_STEPS, t('filterUpload'))}
            {steps('minDown', DOWNLOAD_STEPS, t('filterDownload'))}
          </div>
          <label className="flex min-h-9 items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-5 accent-leaf"
              checked={filters.testedOnly}
              onChange={(e) => onChange({ testedOnly: e.target.checked })}
            />
            {t('filterTestedOnly')}
          </label>
        </>
      )}
      <div role="group" aria-label={t('filterCategories')} className="flex gap-1.5 overflow-x-auto py-1 min-[56rem]:flex-wrap">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            className="chip"
            aria-pressed={filters.categories.has(c)}
            onClick={() => toggle(c)}
          >
            <Icon node={CATEGORY_ICONS[c]} size={16} />
            {t(`category_${c}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
