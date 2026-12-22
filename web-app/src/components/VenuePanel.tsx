import { ArrowLeft, Check, ExternalLink, Link, Store, TriangleAlert } from 'lucide';
import { useEffect, useRef, useState } from 'react';
import type { VenueScore } from '@shared/contracts/api_types';
import { API_BASE, LINKS } from '../config';
import { useI18n } from '../i18n';
import { type Point, haversine } from '../services/geo';
import { listFacts } from '../services/facts';
import type { Venue } from '../services/venues';
import { Icon } from './Icon';
import { OwnerForm } from './OwnerForm';
import { SpeedBadge } from './SpeedBadge';

function Speed({ score }: { score: VenueScore }) {
  const { t, count, number, date } = useI18n();
  const value = (mbps: number, capped: boolean) => (capped ? t('atLeast', { value: mbps }) : number(mbps));
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {(
          [
            ['download', value(score.down, score.down_at_least), 'Mbps'],
            ['upload', value(score.up, score.up_at_least), 'Mbps'],
          ] as const
        ).map(([key, text, unit]) => (
          <div key={key}>
            <dt className="text-sm text-slate-600">{t(key)}</dt>
            <dd className="text-3xl font-bold tracking-tight tabular-nums">
              {text} <span className="text-base font-medium">{unit}</span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <SpeedBadge score={score} />
        {score.tier === 'stale' && <strong>{t('stale')}</strong>}
        <span>
          {t('latency')}: {number(score.latency)} ms{score.server && ` (${score.server})`}
        </span>
      </div>
      {score.up_p25 !== undefined && <p className="mt-2 text-sm">{t('slowerMoments', { value: score.up_p25 })}</p>}
      <p className="mt-2 text-sm text-slate-600">
        {[t('lastTest', { date: date(score.last_day) }), count('tests', score.tests), count('people', score.people)].join(' · ')}
      </p>
    </>
  );
}

const SOURCES: Record<Venue['layer'], string> = {
  overture: 'Overture Maps',
  osm: 'OpenStreetMap',
  ibb: 'İBB',
};

export function VenuePanel({ venue, me, onBack }: { venue: Venue; me: Point | null; onBack: () => void }) {
  const i18n = useI18n();
  const { t, distance } = i18n;
  const [ownerOpen, setOwnerOpen] = useState(false);
  const ownerFacts = venue.ownerFacts ? listFacts(venue.ownerFacts, i18n) : [];
  const heading = useRef<HTMLHeadingElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    heading.current?.focus();
    setCopied(false);
  }, [venue.id]);

  const spot = `?mlat=${venue.lat}&mlon=${venue.lng}#map=19/${venue.lat}/${venue.lng}`;
  const datasets = venue.datasets.filter((d) => d !== 'Overture').map((d) => (d === 'meta' ? 'Meta' : d));
  const source = datasets.length ? `${SOURCES[venue.layer]} (${datasets.join(', ')})` : SOURCES[venue.layer];

  return (
    <article className="px-4 pb-6" aria-labelledby="venue-name">
      <button type="button" className="quiet -ml-2 my-1" onClick={onBack}>
        <Icon node={ArrowLeft} size={18} />
        {t('back')}
      </button>
      <h2 id="venue-name" ref={heading} tabIndex={-1} className="text-2xl leading-tight font-bold tracking-tight outline-none">
        {venue.name}
      </h2>
      <p className="mt-1 text-slate-600">
        {[t(`kind_${venue.category}`), venue.district, me && t('distance', { distance: distance(haversine(me, venue)) })]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {venue.missingSince && (
        <p className="notice mt-3 flex gap-2">
          <Icon node={TriangleAlert} size={18} className="mt-0.5 shrink-0" />
          {t('missing')}
        </p>
      )}

      <section className="mt-5 border-t border-slate-200 pt-4">
        <h3 className="mb-2 font-bold">{t('speed')}</h3>
        {venue.score ? <Speed score={venue.score} /> : <p className="text-slate-700">{t('notTested')}</p>}
      </section>
      {venue.wifi && (
        <section className="mt-5 border-t border-slate-200 pt-4">
          <h3 className="mb-2 font-bold">{t('wifi')}</h3>
          <p className="text-slate-700">{t(`wifi_${venue.wifi}`)}</p>
        </section>
      )}

      {ownerFacts.length > 0 && (
        <section className="mt-5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-3">
          <h3 className="mb-2 font-bold">{t('ownerReported')}</h3>
          <dl className="space-y-1 text-sm">
            {ownerFacts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="text-slate-600">{label}</dt>
                <dd className="text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className="mt-5 flex flex-col items-start border-t border-slate-200 pt-3">
        <a className="quiet -ml-2" href={LINKS.osmMap + spot} target="_blank" rel="noreferrer">
          <Icon node={ExternalLink} size={18} />
          {t('openInOsm')}
        </a>
        <button
          type="button"
          className="quiet -ml-2"
          onClick={() => navigator.clipboard?.writeText(location.href).then(() => setCopied(true), () => setCopied(false))}
        >
          <Icon node={copied ? Check : Link} size={18} />
          <span aria-live="polite">{t(copied ? 'linkCopied' : 'copyLink')}</span>
        </button>
        {API_BASE && (
          <button type="button" className="quiet -ml-2" onClick={() => setOwnerOpen(true)}>
            <Icon node={Store} size={18} />
            {t('ownerAsk')}
          </button>
        )}
      </div>
      <p className="mt-3 text-[13px] text-slate-600">{t('source', { source })}</p>
      {API_BASE && <OwnerForm key={venue.id} api={API_BASE} venue={venue} open={ownerOpen} onClose={() => setOwnerOpen(false)} />}
    </article>
  );
}
