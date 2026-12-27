// next.config.ts — the static security headers every admin response carries
// (2026-12-14). Pins the header names and the CSP directives the panel's own
// pages depend on, so a later edit cannot quietly drop one or break a page.

import { describe, expect, test } from 'vitest';
import nextConfig, { contentSecurityPolicy, securityHeaders, tileImageSource } from '../next.config';
import { MAP_TILE_URL_ENV } from './adminGeo';

function directives(csp: string): Map<string, string> {
  return new Map(
    csp.split(';').map((part) => {
      const [name = '', ...sources] = part.trim().split(/\s+/);
      return [name, sources.join(' ')] as const;
    }),
  );
}

describe('the security headers', () => {
  test('every page gets one CSP plus the hardening headers, and nothing is sent twice', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    expect(rules).toHaveLength(1);
    expect(rules[0]?.source).toBe('/:path*');
    const names = (rules[0]?.headers ?? []).map((header) => header.key);
    expect(names).toEqual([
      'X-Frame-Options',
      'Content-Security-Policy',
      'X-Content-Type-Options',
      'Referrer-Policy',
      'Permissions-Policy',
      'Cross-Origin-Opener-Policy',
      'Cross-Origin-Resource-Policy',
      'X-Robots-Tag',
    ]);
    expect(names).not.toContain('Cross-Origin-Embedder-Policy');
    expect(names).not.toContain('Strict-Transport-Security');
  });

  test('the existing values are kept', () => {
    const headers = new Map(securityHeaders({ isProduction: true, tileUrl: undefined }).map((h) => [h.key, h.value]));
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe('same-origin');
    expect(headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
    expect(headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(headers.get('Permissions-Policy')).toContain('geolocation=()');
    // Edge logs "Unrecognized feature" for browsing-topics on every page.
    expect(headers.get('Permissions-Policy')).not.toContain('browsing-topics');
  });

  test('production CSP: what the pages need, and no eval', () => {
    const csp = directives(contentSecurityPolicy({ isProduction: true, tileSource: null }));
    expect(csp.get('default-src')).toBe("'self'");
    // Next's inline flight scripts, no nonce here.
    expect(csp.get('script-src')).toBe("'self' 'unsafe-inline'");
    // Recharts, Leaflet and the self-sizing bars write style attributes.
    expect(csp.get('style-src')).toBe("'self' 'unsafe-inline'");
    expect(csp.get('img-src')).toBe("'self' data:");
    expect(csp.get('font-src')).toBe("'self'");
    expect(csp.get('connect-src')).toBe("'self'");
    expect(csp.get('object-src')).toBe("'none'");
    expect(csp.get('base-uri')).toBe("'none'");
    // The native POST forms and their relative 303 redirects.
    expect(csp.get('form-action')).toBe("'self'");
    expect(csp.get('frame-src')).toBe("'none'");
    expect(csp.get('frame-ancestors')).toBe("'none'");
    expect([...csp.values()].join(' ')).not.toContain('unsafe-eval');
  });

  test('development CSP adds only eval and the hot-reload socket', () => {
    const csp = directives(contentSecurityPolicy({ isProduction: false, tileSource: null }));
    expect(csp.get('script-src')).toBe("'self' 'unsafe-inline' 'unsafe-eval'");
    expect(csp.get('connect-src')).toBe("'self' ws:");
  });

  test('map tiles: only an approved https origin, never a blanket https:', () => {
    expect(MAP_TILE_URL_ENV).toBe('ADMIN_MAP_TILE_URL');
    expect(tileImageSource(undefined)).toBeNull();
    expect(tileImageSource('  ')).toBeNull();
    expect(tileImageSource('http://tile.example.org/{z}/{x}/{y}.png')).toBeNull();
    expect(tileImageSource('not a url')).toBeNull();
    expect(tileImageSource('https://{s}.tile.example.org/{z}/{x}/{y}.png')).toBe('https://*.tile.example.org');
    expect(tileImageSource('https://tiles.example.com/{z}/{x}/{y}.png?key=abc')).toBe('https://tiles.example.com');
    expect(tileImageSource('https://a{s}.tile.example.org/{z}/{x}/{y}.png')).toBeNull();
    const csp = directives(contentSecurityPolicy({ isProduction: true, tileSource: 'https://*.tile.example.org' }));
    expect(csp.get('img-src')).toBe("'self' data: https://*.tile.example.org");
  });
});
