import {
  AttributionControl,
  type GeoJSONSource,
  GeolocateControl,
  type MapLayerMouseEvent,
  Map as MapLibreMap,
  NavigationControl,
  type StyleSpecification,
  setWorkerUrl,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { type RefObject, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { MAP_STYLES, type MapStyle } from '../config';
import { useI18n } from '../i18n';
import type { Bounds, Point } from '../services/geo';
import type { Venue } from '../services/venues';
import { drawPin, pinName } from './pins';

setWorkerUrl(workerUrl);

export interface View {
  bounds: Bounds;
  centre: Point;
}

export interface MapHandle {
  fit: (bounds: Bounds) => void;
  show: (point: Point) => void;
}

interface Props {
  handle: RefObject<MapHandle | null>;
  venues: readonly Venue[];
  chosen: Venue | null;
  start: Bounds;
  mapStyle: MapStyle;
  onChoose: (id: string) => void;
  onView: (view: View) => void;
  onLocate: (point: Point) => void;
}

const VENUES = 'venues';
const CHOSEN = 'chosen-venue';
const CLUSTER_UNTIL_ZOOM = 15;
const EMPTY = { type: 'FeatureCollection', features: [] } as const;
const PLAIN_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'plain', type: 'background', paint: { 'background-color': '#e2e8f0' } }],
};

const toFeatures = (venues: readonly Venue[]) => ({
  type: 'FeatureCollection' as const,
  features: venues.map((v) => ({
    type: 'Feature' as const,
    properties: { id: v.id, name: v.name, image: pinName(v) },
    geometry: { type: 'Point' as const, coordinates: [v.lng, v.lat] },
  })),
});

const toChosen = (venue: Venue | null) =>
  venue
    ? {
        type: 'Feature' as const,
        properties: { image: `chosen:${venue.category}` },
        geometry: { type: 'Point' as const, coordinates: [venue.lng, venue.lat] },
      }
    : EMPTY;

function addVenueLayers(map: MapLibreMap) {
  map.addSource(VENUES, {
    type: 'geojson',
    data: EMPTY,
    cluster: true,
    clusterRadius: 46,
    clusterMaxZoom: CLUSTER_UNTIL_ZOOM,
  });
  map.addSource(CHOSEN, { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'groups',
    type: 'symbol',
    source: VENUES,
    filter: ['has', 'point_count'],
    layout: {
      'icon-image': ['concat', 'group:', ['to-string', ['get', 'point_count_abbreviated']]],
      'icon-allow-overlap': true,
    },
  });
  map.addLayer({
    id: 'pins',
    type: 'symbol',
    source: VENUES,
    filter: ['!', ['has', 'point_count']],
    layout: { 'icon-image': ['get', 'image'], 'icon-allow-overlap': true },
  });
  // Names need the font files that come with the base map.
  if (map.getStyle().glyphs) {
    map.addLayer({
      id: 'names',
      type: 'symbol',
      source: VENUES,
      minzoom: CLUSTER_UNTIL_ZOOM + 0.5,
      filter: ['!', ['has', 'point_count']],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-anchor': 'top',
        'text-offset': [0, 1.1],
        'text-max-width': 9,
      },
      paint: { 'text-color': '#0f172a', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
    });
  }
  map.addLayer({
    id: 'chosen',
    type: 'symbol',
    source: CHOSEN,
    layout: { 'icon-image': ['get', 'image'], 'icon-anchor': 'bottom', 'icon-allow-overlap': true },
  });
}

/** The detailed style draws its own cafes and shops, which would look like ours. */
function hideBaseMapPlaces(map: MapLibreMap) {
  for (const layer of map.getStyle().layers) {
    if ('source-layer' in layer && layer['source-layer'] === 'poi') {
      map.setLayoutProperty(layer.id, 'visibility', 'none');
    }
  }
}

export default function MapView({ handle, venues, chosen, start, mapStyle, onChoose, onView, onLocate }: Props) {
  const { t, language } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(0); // counts style loads, because a new style drops our layers
  const [failed, setFailed] = useState(false);
  const callbacks = useRef({ onChoose, onView, onLocate });
  useEffect(() => {
    callbacks.current = { onChoose, onView, onLocate };
  });
  const firstStart = useRef(start);
  const loadedStyle = useRef(mapStyle);

  useEffect(() => {
    if (!box.current) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: box.current,
        style: MAP_STYLES[loadedStyle.current],
        bounds: firstStart.current,
        fitBoundsOptions: { padding: 16 },
        minZoom: 8,
        maxZoom: 19,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        ...(calm ? { fadeDuration: 0 } : {}),
      });
    } catch {
      setFailed(true); // no WebGL
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.addControl(new AttributionControl({ compact: false }), 'bottom-right');
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    const locate = new GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false });
    locate.on('geolocate', (e) => callbacks.current.onLocate({ lat: e.coords.latitude, lng: e.coords.longitude }));
    map.addControl(locate, 'top-right');

    const report = () => {
      const b = map.getBounds();
      const c = map.getCenter();
      callbacks.current.onView({
        bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
        centre: { lat: c.lat, lng: c.lng },
      });
    };
    map.on('moveend', report);
    map.on('resize', report);
    map.setMissingStyleImageResolver((id) => {
      const image = map.hasImage(id) ? null : drawPin(id);
      if (image) map.addImage(id, image.data, { pixelRatio: image.pixelRatio });
    });
    map.on('style.load', () => {
      hideBaseMapPlaces(map);
      addVenueLayers(map);
      setReady((n) => n + 1);
      report();
    });
    let usingPlainStyle = false;
    map.on('error', () => {
      if (map.isStyleLoaded() || usingPlainStyle || map.getSource(VENUES)) return;
      usingPlainStyle = true;
      setFailed(true);
      map.setStyle(PLAIN_STYLE);
    });

    map.on('click', 'groups', async (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      if (feature?.geometry.type !== 'Point') return;
      const [lng, lat] = feature.geometry.coordinates;
      if (lng === undefined || lat === undefined) return;
      const zoom = await map.getSource<GeoJSONSource>(VENUES)?.getClusterExpansionZoom(feature.properties.cluster_id);
      if (zoom !== undefined) map.easeTo({ center: [lng, lat], zoom, animate: !calm });
    });
    map.on('click', 'pins', (e: MapLayerMouseEvent) => {
      const id: unknown = e.features?.[0]?.properties.id;
      if (typeof id === 'string') callbacks.current.onChoose(id);
    });
    for (const layer of ['groups', 'pins']) {
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }
    return () => {
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    if (loadedStyle.current === mapStyle) return;
    loadedStyle.current = mapStyle;
    mapRef.current?.setStyle(MAP_STYLES[mapStyle], { diff: false });
  }, [mapStyle]);

  useEffect(() => {
    if (ready) mapRef.current?.getSource<GeoJSONSource>(VENUES)?.setData(toFeatures(venues));
  }, [venues, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.getSource<GeoJSONSource>(CHOSEN)?.setData(toChosen(chosen));
    map.setFilter('pins', ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'id'], chosen?.id ?? '']]);
  }, [chosen, ready]);

  useEffect(() => {
    mapRef.current?.getCanvas().setAttribute('aria-label', t('mapLabel'));
  }, [t, language]);

  useImperativeHandle(handle, () => {
    const animate = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return {
      fit: (bounds) => mapRef.current?.fitBounds(bounds, { padding: 32, maxZoom: 16, animate: animate() }),
      show: ({ lat, lng }) => {
        const map = mapRef.current;
        if (map) map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 15.5), animate: animate() });
      },
    };
  });

  return (
    <div className="absolute inset-0" data-map-ready={ready > 0}>
      <div ref={box} className="h-full w-full" />
      {failed && (
        <p role="status" className="notice absolute top-3 left-3 max-w-72 shadow-md">
          {t('mapFailed')}
        </p>
      )}
    </div>
  );
}
