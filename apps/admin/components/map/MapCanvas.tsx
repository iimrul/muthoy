'use client';

// Batch 3 §8.6 — the Leaflet canvas. The ONLY file in the panel that touches
// Leaflet, and it is reached solely through MapLoader's `next/dynamic` call
// with `ssr: false`.
//
// A 'use client' BOUNDARY IS NOT AN SSR BOUNDARY. Next still server-pre-renders
// a client component to produce the initial HTML, so a module-scope
// `import 'leaflet'` would execute on the server and throw `window is not
// defined` during `next build`. So Leaflet is imported with a dynamic
// `await import('leaflet')` INSIDE the effect, which only ever runs in a
// browser. The `ssr: false` option cannot live on the /maps page either — Next
// 15 rejects it inside a Server Component — which is why MapLoader exists.
//
// WHAT THIS COMPONENT RECEIVES: already-reduced markers. A marker is an id, a
// name, a pair, a colour and a district (lib/adminGeo.ts). No row, no Supabase
// client, no credential, and nothing that needed a permission to read.
//
// NO IMAGE IS REQUESTED, FROM ANYWHERE. Leaflet's default marker is an `<img>`
// resolved relative to its stylesheet, which in a bundled app becomes a request
// for a file that is not there — and from a CDN if the stylesheet came from one.
// `circleMarker` is drawn by Leaflet itself as SVG, so there is no icon asset to
// ship, to mis-resolve, or to fetch from a third party. The plan asks for
// bundled icons rather than CDN-relative ones; drawing them is the same
// guarantee with nothing left to get wrong.

import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import { markerColorForPlan, type MapMarker } from '../../lib/adminGeo';

interface MapCanvasProps {
  tileUrl: string;
  tileAttribution: string;
  markers: readonly MapMarker[];
  /** The map region's accessible name, already translated. */
  label: string;
  /** The popup link's words, already translated. */
  openText: string;
  /** Shown instead of the map when it cannot be created, already translated. */
  failedText: string;
  /** The zoom buttons' titles, already translated. */
  zoomInText: string;
  zoomOutText: string;
  /** A marker colour's plan line for the popup, already translated. */
  planByColor: Readonly<Record<string, string>>;
}

/** Dhaka, for a configured map with nothing on it. */
const FALLBACK_CENTER: [number, number] = [23.8103, 90.4125];
const FALLBACK_ZOOM = 7;
const MARKER_RADIUS = 8;

/**
 * The brand token each plan colour is drawn in, so a marker matches the
 * legend on the page and follows the day / night theme. lib/adminGeo.ts still
 * decides the plan colour; this only says which token stands for it.
 */
const TOKEN_FOR_COLOR: ReadonlyMap<string, string> = new Map([
  [markerColorForPlan('pro'), '--admin-series1'],
  [markerColorForPlan('ultra'), '--admin-series4'],
  [markerColorForPlan('free'), '--admin-muted'],
]);

/**
 * A CSS colour for a token, read from the live theme. SVG presentation
 * attributes (which Leaflet writes) cannot hold `var(...)`, so the value is
 * resolved here; an unknown colour or a missing token keeps the given colour.
 */
function themedColor(color: string, styles: CSSStyleDeclaration): string {
  const token = TOKEN_FOR_COLOR.get(color);
  const channels = token === undefined ? '' : styles.getPropertyValue(token).trim();
  return channels.length > 0 ? 'rgb(' + channels + ')' : color;
}

// Leaflet's own controls and popups, restyled from the brand tokens so they
// follow the theme: surface cards, ink text, rounded corners, the card shadow.
const LEAFLET_THEME = [
  'h-[30rem] w-full overflow-hidden rounded-xl border border-black/10 bg-offWhite',
  '[&_.leaflet-popup-content-wrapper]:rounded-2xl [&_.leaflet-popup-content-wrapper]:bg-white',
  '[&_.leaflet-popup-content-wrapper]:text-richBlack [&_.leaflet-popup-content-wrapper]:shadow-card',
  '[&_.leaflet-popup-tip]:bg-white [&_.leaflet-popup-close-button]:text-midGray',
  '[&_.leaflet-bar]:overflow-hidden [&_.leaflet-bar]:rounded-xl [&_.leaflet-bar]:border-black/10',
  '[&_.leaflet-bar_a]:bg-white [&_.leaflet-bar_a]:text-richBlack',
  '[&_.leaflet-control-attribution]:bg-white/80 [&_.leaflet-control-attribution]:text-midGray',
].join(' ');
export default function MapCanvas({
  tileUrl,
  tileAttribution,
  markers,
  label,
  openText,
  failedText,
  zoomInText,
  zoomOutText,
  planByColor,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // The live map, so Strict Mode's second mount can tell that a map already
  // exists on this container. A second `L.map()` on the same element throws
  // "Map container is already initialized."
  const mapRef = useRef<unknown>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    // THE STALENESS FLAG, and why it is not optional. `await import()` resolves
    // on a later tick. In development Strict Mode mounts, unmounts and
    // remounts, so the first effect's import can resolve AFTER its cleanup has
    // run — initialising a map into a container that is no longer on the page,
    // and leaking it, because the cleanup that would have removed it already
    // finished. The flag is captured per effect run, so each run can tell
    // whether it is still the current one.
    let stale = false;

    async function create(): Promise<void> {
      const element = containerRef.current;
      if (element === null || mapRef.current !== null) return;

      try {
        const leaflet = await import('leaflet');
        if (stale || containerRef.current === null || mapRef.current !== null) return;

        // No attribution control of our own: the tile layer adds one, and two
        // would stack.
        // Leaflet's own zoom control is titled in English, so it is replaced
        // by one with the page's words.
        const map = leaflet.map(element, { attributionControl: true, zoomControl: false });
        mapRef.current = map;
        leaflet.control.zoom({ zoomInTitle: zoomInText, zoomOutTitle: zoomOutText }).addTo(map);

        leaflet.tileLayer(tileUrl, { attribution: tileAttribution, maxZoom: 18 }).addTo(map);

        const points: [number, number][] = markers.map((marker) => [
          marker.latitude,
          marker.longitude,
        ]);

        const styles = getComputedStyle(element);
        // A ring in the surface colour keeps a marker readable on any tile.
        const surface = styles.getPropertyValue('--admin-surface').trim();
        const ring = surface.length > 0 ? 'rgb(' + surface + ')' : 'white';

        for (const [index, marker] of markers.entries()) {
          const point = points[index];
          if (point === undefined) continue;
          const fill = themedColor(marker.color, styles);
          leaflet
            .circleMarker(point, {
              radius: MARKER_RADIUS,
              color: ring,
              fillColor: fill,
              fillOpacity: 0.9,
              weight: 2,
            })
            // The popup carries the fields the summary panel shows plus a link
            // to the drill-down. Built from Leaflet's own DOM rather than an
            // HTML string, so a pharmacy name cannot become markup.
            .bindPopup(popupFor(marker, openText, planLine(planByColor, marker.color)))
            .addTo(map);
        }

        if (points.length === 1 && points[0] !== undefined) {
          map.setView(points[0], 14);
        } else if (points.length > 1) {
          map.fitBounds(leaflet.latLngBounds(points).pad(0.2));
        } else {
          map.setView(FALLBACK_CENTER, FALLBACK_ZOOM);
        }
      } catch (error: unknown) {
        if (stale) return;
        // A tile provider that cannot be reached, or a Leaflet chunk that
        // failed to load. Reported in the page rather than left as a blank
        // rectangle, which would read as "no pharmacies".
        console.error('[admin] the map could not be created:', error);
        setFailure(failedText);
      }
    }

    void create();

    return () => {
      stale = true;
      const map = mapRef.current;
      // Cleared BEFORE remove(), so a resolution racing the teardown sees a
      // null ref and does not re-enter.
      mapRef.current = null;
      if (map !== null && typeof map === 'object' && 'remove' in map) {
        (map as { remove: () => void }).remove();
      }
    };
  }, [tileUrl, tileAttribution, markers, openText, failedText, zoomInText, zoomOutText, planByColor]);

  if (failure !== null) {
    return (
      <div role="alert" className="rounded-xl border border-black/10 bg-offWhite p-4 text-sm text-richBlack">
        {failure}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      // A height is required: Leaflet measures its container, and a container
      // with no height renders a map of no height.
      className={LEAFLET_THEME}
      role="application"
      aria-label={label}
    />
  );
}

/** The plan line for a colour; an own key only, so `__proto__` finds nothing. */
function planLine(planByColor: Readonly<Record<string, string>>, color: string): string | null {
  return Object.hasOwn(planByColor, color) ? planByColor[color] ?? null : null;
}

/** A popup built as DOM, so a pharmacy's name is text and never markup. */
function popupFor(marker: MapMarker, openText: string, plan: string | null): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col gap-1 font-sans text-sm';

  const name = document.createElement('p');
  name.className = 'm-0 text-base font-semibold text-richBlack';
  name.textContent = marker.name;
  wrapper.append(name);

  if (marker.district !== null) {
    const district = document.createElement('p');
    district.className = 'm-0 text-midGray';
    district.textContent = marker.district;
    wrapper.append(district);
  }

  if (plan !== null) {
    const planText = document.createElement('p');
    planText.className = 'm-0 text-midGray';
    planText.textContent = plan;
    wrapper.append(planText);
  }

  const link = document.createElement('a');
  link.href = '/shops/' + marker.shopId;
  link.textContent = openText;
  link.className = 'font-semibold text-brand-deepGreen underline';
  wrapper.append(link);

  return wrapper;
}
