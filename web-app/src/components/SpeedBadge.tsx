import { useI18n } from '../i18n';
import { BAND_COLOURS } from '../map/pins';
import { speedBand } from '../services/venues';
import type { VenueScore } from '@shared/contracts/api_types';

export function SpeedBadge({ score }: { score: VenueScore }) {
  const { t, number } = useI18n();
  const band = speedBand(score.down, score.up);
  const stale = score.tier === 'stale';
  const { fill, text } = BAND_COLOURS[band];
  return (
    <span
      className="shrink-0 rounded-full border-2 px-2 py-0.5 text-[13px] font-semibold tabular-nums"
      style={
        stale
          ? { background: '#f1f5f9', color: '#334155', borderColor: '#475569', borderStyle: 'dashed' }
          : { background: fill, color: text, borderColor: fill }
      }
    >
      <span className="sr-only">
        {t(`band_${band}`)}, {t('download')} {number(Math.round(score.down))}, {t('upload')} {number(Math.round(score.up))} Mbps
      </span>
      <span aria-hidden="true">
        ↓{Math.round(score.down)} ↑{Math.round(score.up)}
      </span>
    </span>
  );
}
