import type { NextConfig } from 'next';

// The environment variable that holds the map tile address. The name is owned
// by lib/adminGeo.ts (MAP_TILE_URL_ENV); lib/adminSecurityHeaders.test.ts
// checks the two stay the same. Not imported, so loading this config never
// pulls the app's own modules in.
const MAP_TILE_URL_ENV = 'ADMIN_MAP_TILE_URL';

/**
 * The origin map tiles may load from, as a CSP source, or null.
 *
 * Leaflet's `{s}` subdomain becomes a CSP wildcard label (`*.tile.example`);
 * the other `{x}`-style slots are filled with a digit just to parse the
 * address. Unset, unparseable or non-https means NO third-party image is
 * allowed, so the browser enforces gate E14 (no tile provider until one is
 * approved) as well as the page does.
 */
export function tileImageSource(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value.replace(/\{s\}/g, 'tilesub').replace(/\{[a-z0-9_]+\}/gi, '0'));
    if (url.protocol !== 'https:') return null;
    const labels = url.hostname.split('.');
    // `{s}` that is not the whole leftmost label cannot become a CSP wildcard.
    if (labels.some((label, index) => label.includes('tilesub') && (index !== 0 || label !== 'tilesub'))) return null;
    return 'https://' + (labels[0] === 'tilesub' ? '*.' + labels.slice(1).join('.') : url.host);
  } catch {
    return null;
  }
}

/**
 * One Content-Security-Policy, static (no nonce, no middleware).
 *
 * - script-src needs 'unsafe-inline': the App Router streams its payload as
 *   inline `self.__next_f.push(...)` scripts and there is no nonce here. Dev
 *   (React Refresh) also needs 'unsafe-eval'; production never gets it.
 * - style-src needs 'unsafe-inline': style attributes from Recharts, Leaflet
 *   and the bars that size themselves (PeriodBar, Meter, RankedBars...).
 * - next/font serves every font from /_next/static/media, so font-src 'self'.
 * - form-action 'self': every write is a native same-origin POST whose 303
 *   redirect is relative, so the redirect stays allowed too.
 * - frame-ancestors 'none' (with X-Frame-Options DENY): the panel has write
 *   buttons behind a session, so nothing may frame it (clickjacking).
 *
 * Because of 'unsafe-inline' this limits WHERE content comes from and goes
 * to; React's escaping is still what stops injected markup. Headers are fixed
 * at `next build`: changing ADMIN_MAP_TILE_URL needs a rebuild.
 */
export function contentSecurityPolicy(options: { isProduction: boolean; tileSource: string | null }): string {
  const { isProduction, tileSource } = options;
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'" + (isProduction ? '' : " 'unsafe-eval'"),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:" + (tileSource === null ? '' : ' ' + tileSource),
    "font-src 'self'",
    // ws: only for the development server's hot-reload socket.
    "connect-src 'self'" + (isProduction ? '' : ' ws:'),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function securityHeaders(options: { isProduction: boolean; tileUrl: string | undefined }): { key: string; value: string }[] {
  return [
    { key: 'X-Frame-Options', value: 'DENY' },
    {
      key: 'Content-Security-Policy',
      value: contentSecurityPolicy({ isProduction: options.isProduction, tileSource: tileImageSource(options.tileUrl) }),
    },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    // Also keeps /shops/<id> addresses from reaching the tile provider.
    { key: 'Referrer-Policy', value: 'same-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()',
    },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
    { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
    // No Cross-Origin-Embedder-Policy: it would block tile images that send no
    // CORP header. No Strict-Transport-Security while the panel is served over
    // plain http on 127.0.0.1, where browsers ignore it anyway.
  ];
}

// @muthoy/* workspace packages ship raw TypeScript (their `main` is src/index.ts),
// so Next must compile them rather than treat them as pre-built node_modules.
const nextConfig: NextConfig = {
  transpilePackages: ['@muthoy/constants', '@muthoy/types', '@muthoy/utils'],
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders({
          isProduction: process.env.NODE_ENV === 'production',
          tileUrl: process.env[MAP_TILE_URL_ENV],
        }),
      },
    ];
  },
};

export default nextConfig;
