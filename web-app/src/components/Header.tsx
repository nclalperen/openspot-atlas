import { Info, Search, X } from 'lucide';
import { useI18n } from '../i18n';
import { Icon } from './Icon';

interface Props {
  query: string;
  onQuery: (query: string) => void;
  onAbout: () => void;
}

export function Header({ query, onQuery, onAbout }: Props) {
  const { t, language, setLanguage } = useI18n();
  const other = language === 'tr' ? 'en' : 'tr';
  return (
    <header className="on-ink bg-ink px-4 pt-3 pb-4 text-white [grid-area:head]">
      <a href="#results" className="sr-only focus:not-sr-only focus:mb-2 focus:block focus:underline">
        {t('skipToList')}
      </a>
      <div className="flex items-center gap-2.5">
        <img src="./assets/logo-icon.svg" alt="" width={34} height={34} />
        <div className="min-w-0 flex-1">
          <h1 className="text-lg leading-tight font-bold tracking-tight">OpenSpot Atlas</h1>
          <p className="truncate text-[13px] text-slate-300">{t('tagline')}</p>
        </div>
        <button
          type="button"
          lang={other}
          className="min-h-10 rounded-lg px-2 text-sm font-semibold hover:bg-white/10"
          onClick={() => setLanguage(other)}
        >
          {t('switchLanguage')}
        </button>
        <button
          type="button"
          aria-label={t('about')}
          className="grid size-10 place-items-center rounded-lg hover:bg-white/10"
          onClick={onAbout}
        >
          <Icon node={Info} />
        </button>
      </div>
      <search className="relative mt-3 block">
        <Icon node={Search} size={18} className="pointer-events-none absolute top-3 left-3 text-slate-500" />
        <input
          type="search"
          aria-label={t('search')}
          placeholder={t('searchHint')}
          value={query}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => onQuery(e.target.value)}
          className="h-11 w-full rounded-lg bg-white pr-11 pl-10 text-base text-ink placeholder:text-slate-500 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            aria-label={t('clearSearch')}
            className="absolute top-0.5 right-0.5 grid size-10 place-items-center rounded-lg text-slate-600"
            onClick={() => onQuery('')}
          >
            <Icon node={X} size={18} />
          </button>
        )}
      </search>
    </header>
  );
}
