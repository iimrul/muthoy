'use client';

// Batch 3 §8.6 — the thin loader that owns the `ssr: false` call.
//
// IT EXISTS FOR ONE REASON. `next/dynamic(..., { ssr: false })` is REJECTED
// inside a Server Component in Next 15 and 16 and fails `next build`, so the option
// cannot live on the /maps page. It has to live in a client file, and that file
// should contain nothing else — a loader that also rendered the map would pull
// Leaflet into its own module graph and the `ssr: false` would protect nothing.
//
// THE PAGE IMPORTS ONLY THIS FILE. MapCanvas is reached solely through the
// dynamic import below, which is what keeps Leaflet out of the server bundle.
//
// AND IT IS ONLY RENDERED FOR A `ready` MAP. Its props carry a REQUIRED
// `tileUrl: string`, so the unconfigured state cannot reach it — there is no
// value of its props that means "no tile provider". With no provider
// configured the page renders its empty state instead, this component is never
// mounted, the dynamic import is never triggered, and Leaflet never loads. The
// type is the enforcement, and §8.6's "no third-party request" claim rests on
// it.

import { createContext, useContext } from 'react';
import dynamic from 'next/dynamic';
import type { MapMarker } from '../../lib/adminGeo';

interface MapLoaderProps {
  tileUrl: string;
  tileAttribution: string;
  markers: readonly MapMarker[];
  /** The page's words, already translated: a client file never sees `t`. */
  words: MapWords;
}

/** Every sentence the map prints, as finished strings. */
export interface MapWords {
  loading: string;
  /** The map region's accessible name. */
  label: string;
  /** The popup link to a pharmacy's own page. */
  open: string;
  /** Shown in place of the map when Leaflet or the tiles fail. */
  failed: string;
  /** The titles of Leaflet's zoom buttons. */
  zoomIn: string;
  zoomOut: string;
  /**
   * The plan line of a marker's popup, keyed by the marker's colour (the only
   * plan fact a marker carries), so the plan is never told by colour alone.
   */
  planByColor: Readonly<Record<string, string>>;
}

/**
 * The fallback is a LABELLED placeholder, not a spinner.
 *
 * It is what a reader sees before any JavaScript runs, so it says what the
 * region is and that it is loading. A bare grey rectangle is indistinguishable
 * from a map with nothing on it.
 */
/**
 * `next/dynamic` gives its `loading` component no props, so the translated
 * words reach the placeholder through a context the loader provides.
 */
const LoadingText = createContext('Loading the pharmacy map…');

function MapPlaceholder() {
  const text = useContext(LoadingText);
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex h-[30rem] w-full items-center justify-center rounded-xl bg-offWhite text-sm text-midGray"
    >
      {text}
    </div>
  );
}

const MapCanvas = dynamic(() => import('./MapCanvas'), {
  ssr: false,
  loading: () => <MapPlaceholder />,
});

export default function MapLoader({ tileUrl, tileAttribution, markers, words }: MapLoaderProps) {
  return (
    <LoadingText.Provider value={words.loading}>
      <MapCanvas
        tileUrl={tileUrl}
        tileAttribution={tileAttribution}
        markers={markers}
        label={words.label}
        openText={words.open}
        failedText={words.failed}
        zoomInText={words.zoomIn}
        zoomOutText={words.zoomOut}
        planByColor={words.planByColor}
      />
    </LoadingText.Provider>
  );
}
