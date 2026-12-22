import { List, Map as MapIcon } from 'lucide';
import { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { About } from './components/About';
import { Filters } from './components/Filters';
import { Header } from './components/Header';
import { Icon } from './components/Icon';
import { VenueList, rowId } from './components/VenueList';
import { VenuePanel } from './components/VenuePanel';
import type { MapStyle } from './config';
import { useI18n } from './i18n';
import type { MapHandle, View } from './map/MapView';
import {
  ENOUGH_TESTED,
  type Filters as FilterState,
  applyFilters,
  countTested,
  matchDistricts,
  sortForList,
  startFilters,
} from './services/filter';
import { type Bounds, type Point, boundsOf, inside } from './services/geo';
import { type Atlas, isOutdated, loadAtlas } from './services/load';
import { CATEGORIES } from './services/venues';

/** Stands in when the map code cannot be downloaded, so the list keeps working. */
function NoMap() {
  return <p className="notice absolute top-3 left-3 max-w-72">{useI18n().t('mapFailed')}</p>;
}

const MapView = lazy(() => import('./map/MapView').catch(() => ({ default: NoMap })));

const idFromAddress = () => /^#(v_[0-9a-f]{12})$/.exec(location.hash)?.[1] ?? null;
const viewOf = (bounds: Bounds): View => ({
  bounds,
  centre: { lat: (bounds[1] + bounds[3]) / 2, lng: (bounds[0] + bounds[2]) / 2 },
});

export function App() {
  const { t } = useI18n();
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [failed, setFailed] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [filters, setFilters] = useState<FilterState>(startFilters);

  const load = useCallback(() => {
    setFailed(false);
    loadAtlas().then(
      (loaded) => {
        const tested = countTested(loaded.venues, loaded.manifest.launch_area.bbox);
        // Keep what someone typed while the places were loading.
        setFilters(({ query }) => ({ ...startFilters(tested >= ENOUGH_TESTED), query }));
        setAtlas(loaded);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);

  const change = useCallback((next: Partial<FilterState>) => setFilters((f) => ({ ...f, ...next })), []);

  return (
    <div className="shell">
      <Header query={filters.query} onQuery={(query) => change({ query })} onAbout={() => setAboutOpen(true)} />
      {atlas ? (
        <Explorer atlas={atlas} filters={filters} onFilters={change} />
      ) : (
        <main className="p-4 [grid-area:map]" id="results">
          {failed ? (
            <div role="alert">
              <p>{t('loadFailed')}</p>
              <button type="button" className="quiet -ml-2" onClick={load}>
                {t('retry')}
              </button>
            </div>
          ) : (
            <p role="status">{t('loading')}</p>
          )}
        </main>
      )}
      <About open={aboutOpen} atlas={atlas} onClose={() => setAboutOpen(false)} />
    </div>
  );
}

interface ExplorerProps {
  atlas: Atlas;
  filters: FilterState;
  onFilters: (change: Partial<FilterState>) => void;
}

function Explorer({ atlas, filters, onFilters }: ExplorerProps) {
  const { t, count, date } = useI18n();
  const { venues, manifest } = atlas;
  const start = manifest.launch_area.bbox;
  const map = useRef<MapHandle>(null);
  const [view, setView] = useState<View>(() => viewOf(start));
  const [me, setMe] = useState<Point | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyle>('minimal');
  const [chosenId, setChosenId] = useState(idFromAddress);
  const [open, setOpen] = useState(true);

  const byId = useMemo(() => new Map(venues.map((v) => [v.id, v])), [venues]);
  const chosen = (chosenId && byId.get(chosenId)) || null;
  const categories = useMemo(() => CATEGORIES.filter((c) => venues.some((v) => v.category === c)), [venues]);
  const tested = useMemo(() => countTested(venues), [venues]);

  const active = useDeferredValue(filters);
  const matching = useMemo(() => applyFilters(venues, active), [venues, active]);
  const searching = active.query.trim() !== '';
  const listed = useMemo(
    () => sortForList(searching ? matching : matching.filter((v) => inside(view.bounds, v)), view.centre),
    [matching, searching, view],
  );
  const districts = useMemo(() => matchDistricts(venues, active.query), [venues, active.query]);

  useEffect(() => {
    const follow = () => setChosenId(idFromAddress());
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);

  const choose = useCallback(
    (id: string) => {
      if (id !== idFromAddress()) history.pushState(null, '', `#${id}`);
      setChosenId(id);
      setOpen(true);
      const venue = byId.get(id);
      if (venue) map.current?.show(venue);
    },
    [byId],
  );
  const goBack = useCallback(() => {
    history.pushState(null, '', location.pathname + location.search);
    setChosenId(null);
    requestAnimationFrame(() => {
      const row = chosenId && document.getElementById(rowId(chosenId));
      (row || document.getElementById('results'))?.focus();
    });
  }, [chosenId]);
  useEffect(() => {
    if (!chosenId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) goBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chosenId, goBack]);
  const goToDistrict = (district: string) => {
    const box = boundsOf(venues.filter((v) => v.district === district));
    if (box) map.current?.fit(box);
    onFilters({ query: '' });
  };

  // A shared link opens its venue once the map can move to it.
  const openedLink = useRef(false);
  const onView = useCallback(
    (next: View) => {
      setView(next);
      if (openedLink.current) return;
      openedLink.current = true;
      const linked = byId.get(idFromAddress() ?? '');
      if (linked) map.current?.show(linked);
    },
    [byId],
  );

  return (
    <>
      <main
        className="panel flex min-h-0 flex-col overflow-hidden border-t border-slate-300 bg-white [grid-area:panel] min-[56rem]:border-t-0 min-[56rem]:border-r"
        data-open={open}
      >
        <button
          type="button"
          className="quiet mx-2 my-1 justify-center min-[56rem]:hidden"
          aria-expanded={open}
          aria-controls="panel-body"
          onClick={() => setOpen(!open)}
        >
          <Icon node={open ? MapIcon : List} size={18} />
          {t(open ? 'showMap' : 'showList')}
        </button>
        <div id="panel-body" className={`min-h-0 flex-1 overflow-y-auto min-[56rem]:block ${open ? '' : 'hidden'}`}>
          {chosen && <VenuePanel venue={chosen} me={me} onBack={goBack} />}
          <div hidden={chosen !== null}>
            <Filters filters={filters} categories={categories} hasSpeeds={tested > 0} onChange={onFilters} />
            {tested === 0 && <p className="px-4 pt-3 text-sm text-slate-700">{t('noTestsYet')}</p>}
            <div className="px-4 pt-3 pb-1" id="results" tabIndex={-1}>
              <h2 role="status" className="font-bold">
                {count(searching ? 'found' : 'inView', listed.length)}
              </h2>
              {listed.length > 1 && <p className="text-sm text-slate-600">{t('nearestFirst')}</p>}
              {districts.map((d) => (
                <button key={d} type="button" className="quiet -ml-2" onClick={() => goToDistrict(d)}>
                  <Icon node={MapIcon} size={18} />
                  {t('goToDistrict', { district: d })}
                </button>
              ))}
              {listed.length === 0 && (
                <p className="py-2 text-slate-700">
                  {searching ? t('noneFound', { query: active.query.trim() }) : t('noneInView')}
                </p>
              )}
            </div>
            <VenueList
              venues={listed}
              resetKey={searching ? active.query : view.bounds.join()}
              me={me}
              onChoose={choose}
            />
            <footer className="px-4 py-4 text-[13px] text-slate-600">
              <p>{t('updated', { date: date(manifest.updated_at, true) })}</p>
              {isOutdated(manifest.updated_at) && <p className="notice mt-2">{t('outdated')}</p>}
            </footer>
          </div>
        </div>
      </main>

      <section aria-label={t('mapLabel')} className="relative min-h-0 bg-slate-200 [grid-area:map]">
        <Suspense>
          <MapView
            handle={map}
            venues={matching}
            chosen={chosen}
            start={start}
            mapStyle={mapStyle}
            onChoose={choose}
            onView={onView}
            onLocate={setMe}
          />
        </Suspense>
        <div
          role="group"
          aria-label={t('mapStyle')}
          className="absolute bottom-8 left-3 flex overflow-hidden rounded-lg border border-slate-400 bg-white text-sm shadow-sm"
        >
          {(['minimal', 'detailed'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={mapStyle === s}
              className="min-h-9 px-3 font-medium -outline-offset-3 aria-pressed:bg-ink aria-pressed:text-white"
              onClick={() => setMapStyle(s)}
            >
              {t(s === 'minimal' ? 'mapMinimal' : 'mapDetailed')}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
