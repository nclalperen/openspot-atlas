import { X } from 'lucide';
import { useEffect, useRef } from 'react';
import { API_BASE, LINKS } from '../config';
import { useI18n } from '../i18n';
import type { Atlas } from '../services/load';
import { Icon } from './Icon';
import { PrivacyLink } from './PrivacyLink';

export function About({ open, atlas, onClose }: { open: boolean; atlas: Atlas | null; onClose: () => void }) {
  const { t, count } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open) dialog.current?.close();
  }, [open]);
  const link = 'font-medium text-leaf underline';

  return (
    <dialog
      ref={dialog}
      aria-labelledby="about-title"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      className="m-auto max-h-[85dvh] w-[min(34rem,calc(100vw-2rem))] rounded-2xl p-0 text-ink backdrop:bg-ink/60"
    >
      <div className="space-y-3 p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="about-title" className="text-xl font-bold tracking-tight">
            {t('aboutTitle')}
          </h2>
          <button
            type="button"
            aria-label={t('close')}
            className="-mt-2 -mr-2 grid size-10 place-items-center rounded-lg hover:bg-slate-100"
            onClick={onClose}
          >
            <Icon node={X} />
          </button>
        </div>
        <p>{t('aboutWhat')}</p>
        <p>{t('aboutLimits')}</p>
        <h3 className="pt-2 font-bold">{t('aboutPrivacyTitle')}</h3>
        <p>{t('aboutPrivacy')}</p>
        {/* The policy is a draft until the API goes online. */}
        {API_BASE && (
          <p>
            <PrivacyLink />
          </p>
        )}
        <h3 className="pt-2 font-bold">{t('aboutSources')}</h3>
        <ul className="space-y-1.5 text-sm">
          <li>
            <a className={link} href={LINKS.openFreeMap} target="_blank" rel="noreferrer">
              {t('aboutMap')}
            </a>
          </li>
          <li>
            <a className={link} href={LINKS.osmCopyright} target="_blank" rel="noreferrer">
              {t('aboutDistricts')}
            </a>
          </li>
          {atlas && (
            <li>
              <a className={link} href={LINKS.overture} target="_blank" rel="noreferrer">
                {t('aboutPlaces', { release: atlas.manifest.release })}
              </a>
              <ul className="mt-1 list-disc pl-5 text-slate-700">
                {atlas.datasets
                  .filter((d) => d.name !== 'Overture')
                  .map((d) => (
                    <li key={d.name + d.licence}>
                      {d.name === 'meta' ? 'Meta' : d.name}: {count('datasetCount', d.venues)}, {d.licence}
                    </li>
                  ))}
              </ul>
            </li>
          )}
        </ul>
      </div>
    </dialog>
  );
}
