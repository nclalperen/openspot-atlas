import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { CATEGORY_ICONS } from '../map/icons';
import { type Point, haversine } from '../services/geo';
import type { Venue } from '../services/venues';
import { Icon } from './Icon';
import { SpeedBadge } from './SpeedBadge';

const PAGE = 40;

interface Props {
  venues: readonly Venue[];
  /** Changes when a different search or area is shown, so the list starts from the top again. */
  resetKey: string;
  me: Point | null;
  onChoose: (id: string) => void;
}

export const rowId = (id: string) => `row-${id}`;

export function VenueList({ venues, resetKey, me, onChoose }: Props) {
  const { t, distance } = useI18n();
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [resetKey]);

  return (
    <>
      <ul>
        {venues.slice(0, shown).map((v) => (
          <li key={v.id} className="border-b border-slate-100">
            <button
              type="button"
              id={rowId(v.id)}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left -outline-offset-3 hover:bg-slate-50"
              onClick={() => onChoose(v.id)}
            >
              <Icon node={CATEGORY_ICONS[v.category]} className="shrink-0 text-slate-500" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{v.name}</span>
                <span className="block truncate text-sm text-slate-600">
                  {[t(`kind_${v.category}`), v.district, me && distance(haversine(me, v))].filter(Boolean).join(' · ')}
                </span>
              </span>
              {v.score && <SpeedBadge score={v.score} />}
            </button>
          </li>
        ))}
      </ul>
      {venues.length > shown && (
        <button type="button" className="quiet mx-4 my-3" onClick={() => setShown((n) => n + PAGE)}>
          {t('showMore')}
        </button>
      )}
    </>
  );
}
