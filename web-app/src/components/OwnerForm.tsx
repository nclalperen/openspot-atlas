import limits from '@shared/config/limits.json';
import type { Facts, OwnerRequest, OwnerRequestType } from '@shared/contracts/api_types';
import { X } from 'lucide';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { type MessageKey, en } from '../i18n/en';
import { type Outcome, sendOwnerRequest } from '../services/api';
import { FACT_VALUES, OWNER_FIELDS, valueKey } from '../services/facts';
import type { Venue } from '../services/venues';
import { Icon } from './Icon';
import { PrivacyLink } from './PrivacyLink';

const TYPES: readonly OwnerRequestType[] = ['update_specs', 'delist_venue', 'report_closed'];
const [CONTACT_MIN, CONTACT_MAX] = limits.contact_length as [number, number];
const SIZES = {
  data_capped: { field: 'quota_mb', label: 'ownerMegabytes', range: limits.quota_mb },
  time_capped: { field: 'quota_minutes', label: 'ownerMinutes', range: limits.quota_minutes },
} as const;

/** Reads the form into a request. Null when an update would change nothing. */
export function readForm(data: FormData): OwnerRequest | null {
  const text = (name: string) => String(data.get(name) ?? '').trim();
  const type = text('request_type') as OwnerRequestType;
  const note = text('note');
  const request: OwnerRequest = { request_type: type, contact: text('contact'), ...(note && { note }) };
  if (type !== 'update_specs') return request;
  const facts: Facts = {};
  for (const field of OWNER_FIELDS) {
    const value = text(field);
    if (value) facts[field] = value;
  }
  const size = facts.quota === 'data_capped' || facts.quota === 'time_capped' ? SIZES[facts.quota].field : null;
  if (size) facts[size] = Number(text(size));
  if (Object.keys(facts).length > 0) request.facts = facts;
  return request.facts || note ? request : null;
}

const errorKey = (outcome: Outcome) => (`error_${outcome}` in en ? `error_${outcome}` : 'error_other') as MessageKey;

interface Props {
  api: string;
  venue: Venue;
  open: boolean;
  onClose: () => void;
}

export function OwnerForm({ api, venue, open, onClose }: Props) {
  const { t } = useI18n();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const done = useRef<HTMLHeadingElement>(null);
  const [type, setType] = useState<OwnerRequestType>('update_specs');
  const [quota, setQuota] = useState('');
  const [state, setState] = useState<'filling' | 'sending' | 'sent'>('filling');
  const [problem, setProblem] = useState<MessageKey | null>(null);

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open) dialog.current?.close();
  }, [open]);
  useEffect(() => {
    if (state === 'sent') done.current?.focus();
  }, [state]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (state === 'sending') return;
    const request = readForm(new FormData(event.currentTarget));
    if (!request) return setProblem('ownerEmpty');
    setProblem(null);
    setState('sending');
    const outcome = await sendOwnerRequest(api, venue.id, request);
    setState(outcome === 'sent' ? 'sent' : 'filling');
    if (outcome !== 'sent') setProblem(errorKey(outcome));
  };

  const size = quota === 'data_capped' || quota === 'time_capped' ? SIZES[quota] : null;
  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}title`}
      onClose={onClose}
      className="m-auto max-h-[85dvh] w-[min(30rem,calc(100vw-2rem))] rounded-2xl p-0 text-ink backdrop:bg-ink/60"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id={`${id}title`} ref={done} tabIndex={-1} className="text-xl font-bold tracking-tight outline-none">
            {t(state === 'sent' ? 'ownerSentTitle' : 'ownerTitle')}
          </h2>
          <button
            type="button"
            aria-label={t('close')}
            className="-mt-2 -mr-2 grid size-10 shrink-0 place-items-center rounded-lg hover:bg-slate-100"
            onClick={onClose}
          >
            <Icon node={X} />
          </button>
        </div>
        <p className="text-slate-600">{venue.name}</p>

        {state === 'sent' ? (
          <p className="mt-4">{t('ownerSent')}</p>
        ) : (
          <form className="mt-4 space-y-5" onSubmit={submit}>
            <fieldset>
              <legend className="mb-1 font-bold">{t('ownerWhat')}</legend>
              {TYPES.map((value) => (
                <label key={value} className="flex min-h-10 cursor-pointer items-center gap-2.5">
                  <input
                    type="radio"
                    name="request_type"
                    value={value}
                    checked={type === value}
                    className="size-4 accent-leaf"
                    onChange={() => setType(value)}
                  />
                  {t(`owner_${value}`)}
                </label>
              ))}
            </fieldset>

            {/* Kept in place while hidden, so answers survive a change of mind. Disabled fields are not sent. */}
            <fieldset hidden={type !== 'update_specs'} disabled={type !== 'update_specs'} className="min-w-0 space-y-3">
              <p className="text-sm text-slate-600">{t('ownerFactsHint')}</p>
              {OWNER_FIELDS.map((field) => (
                <div key={field} className="grid grid-cols-[2fr_3fr] items-center gap-3 text-sm">
                  <label htmlFor={id + field}>{t(`fact_${field}`)}</label>
                  <select
                    id={id + field}
                    name={field}
                    className="field"
                    onChange={field === 'quota' ? (e) => setQuota(e.target.value) : undefined}
                  >
                    <option value="">{t('ownerNoChange')}</option>
                    {FACT_VALUES[field].map((value) => (
                      <option key={value} value={value}>
                        {t(valueKey(field, value))}
                      </option>
                    ))}
                  </select>
                  {field === 'quota' && size && (
                    <>
                      <label htmlFor={id + size.field}>{t(size.label)}</label>
                      <input
                        key={size.field}
                        id={id + size.field}
                        name={size.field}
                        type="number"
                        inputMode="numeric"
                        required
                        min={size.range[0]}
                        max={size.range[1]}
                        className="field"
                      />
                    </>
                  )}
                </div>
              ))}
              <p className="text-sm text-slate-600">{t('ownerNames')}</p>
            </fieldset>

            <div>
              <label htmlFor={`${id}contact`} className="font-bold">
                {t('ownerContact')}
              </label>
              <p id={`${id}contact-hint`} className="mb-1.5 text-sm text-slate-600">
                {t('ownerContactHint')}
              </p>
              <input
                id={`${id}contact`}
                name="contact"
                required
                minLength={CONTACT_MIN}
                maxLength={CONTACT_MAX}
                autoComplete="email"
                aria-describedby={`${id}contact-hint`}
                className="field"
              />
              <p className="mt-1.5 text-sm">
                <PrivacyLink />
              </p>
            </div>
            <div>
              <label htmlFor={`${id}note`} className="font-bold">
                {t('ownerNote')}
              </label>
              <p id={`${id}note-hint`} className="mb-1.5 text-sm text-slate-600">
                {t('ownerNoteHint')}
              </p>
              <textarea
                id={`${id}note`}
                name="note"
                rows={3}
                maxLength={limits.note_length}
                aria-describedby={`${id}note-hint`}
                className="field py-2"
              />
            </div>

            <div aria-live="assertive">{problem && <p className="notice">{t(problem)}</p>}</div>
            <button
              type="submit"
              aria-disabled={state === 'sending'}
              className="min-h-11 w-full rounded-lg bg-ink px-4 font-semibold text-white hover:bg-slate-700 aria-disabled:bg-slate-600"
            >
              {t(state === 'sending' ? 'ownerSending' : 'ownerSend')}
            </button>
          </form>
        )}
      </div>
    </dialog>
  );
}
