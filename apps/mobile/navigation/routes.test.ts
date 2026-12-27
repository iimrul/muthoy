import { describe, expect, it } from 'vitest';
import {
  authenticatedHome,
  authenticatedHomeCorrection,
  canAccessPath,
  MORE_ROUTES,
  MULTI_SHOP_HREF,
  OWNER_QUICK_LINKS,
  visibleMoreRoutes,
} from './routes';
import { PERMISSION_PRESETS } from '../domain/permissions';
import type { Session } from '../state/sessionStore';

const owner: Session = { shopId: 's', userId: 'o', role: 'owner' };
const cashier: Session = { shopId: 's', userId: 'c', role: 'staff', permissions: PERMISSION_PRESETS.cashier };
const manager: Session = { shopId: 's', userId: 'm', role: 'manager', permissions: PERMISSION_PRESETS.manager };

describe('B1 routes', () => {
  it('maps exact role homes', () => { expect(authenticatedHome(owner)).toBe('/dashboard'); expect(authenticatedHome(cashier)).toBe('/staff-home'); expect(authenticatedHome(manager)).toBe('/staff-home'); });
  it.each([
    ['Staff', cashier, '/', '/staff-home'],
    ['Manager', manager, '/', '/staff-home'],
    ['Owner', owner, '/', '/dashboard'],
  ] as const)('%s settles from / on its canonical home in one redirect', (_label, session, start, expected) => {
    const first = start === '/' ? authenticatedHome(session) : authenticatedHomeCorrection(session, start);
    expect(first).toBe(expected);
    if (!first) throw new Error('Expected an authenticated home');
    expect(authenticatedHomeCorrection(session, first)).toBeNull();
  });
  it('corrects a wrong home directly without a cycle through /', () => {
    expect(authenticatedHomeCorrection(cashier, '/dashboard')).toBe('/staff-home');
    expect(authenticatedHomeCorrection(manager, '/dashboard')).toBe('/staff-home');
    expect(authenticatedHomeCorrection(owner, '/staff-home')).toBe('/dashboard');
    expect(authenticatedHomeCorrection(cashier, '/staff-home')).toBeNull();
    expect(authenticatedHomeCorrection(manager, '/staff-home')).toBeNull();
    expect(authenticatedHomeCorrection(owner, '/dashboard')).toBeNull();
  });
  it('guards owner and staff homes', () => { expect(canAccessPath(owner, '/dashboard')).toBe(true); expect(canAccessPath(manager, '/dashboard')).toBe(false); expect(canAccessPath(manager, '/staff-home')).toBe(true); expect(canAccessPath(owner, '/staff-home')).toBe(false); });
  it('guards the canonical Multi-Shop route without a home redirect loop', () => {
    expect(MULTI_SHOP_HREF).toBe('/multi-shop');
    expect(canAccessPath(owner, MULTI_SHOP_HREF)).toBe(true);
    expect(canAccessPath(cashier, MULTI_SHOP_HREF)).toBe(false);
    expect(canAccessPath(manager, MULTI_SHOP_HREF)).toBe(false);
    expect(authenticatedHomeCorrection(owner, MULTI_SHOP_HREF)).toBeNull();
    expect(MORE_ROUTES.find((route) => route.key === 'multi-shop')?.href).toBe(MULTI_SHOP_HREF);
  });
  it('guards scan and deep links by exact permission', () => { expect(canAccessPath(cashier, '/scan')).toBe(true); expect(canAccessPath({ ...cashier, permissions: { sale_entry: false } }, '/scan')).toBe(false); expect(canAccessPath(cashier, '/reports/report')).toBe(false); expect(canAccessPath(manager, '/reports/report')).toBe(true); });
  it('keeps the stock page closed to a seller whose "View Stock" is off, and selling open', () => {
    // Founder 2026-12-27 (migration 53): such a seller's phone now holds the
    // medicines and batches, because a sale cannot be stored without them. The
    // stock page stays the owner's to give.
    const seller: Session = { ...cashier, permissions: { ...PERMISSION_PRESETS.cashier, inventory_view: false } };
    expect(['/sale', '/scan', '/inventory'].map((path) => canAccessPath(seller, path))).toEqual([true, true, false]);
    expect(canAccessPath(cashier, '/inventory')).toBe(true);
  });
  it('uses exact More visibility/order', () => {
    // H-6: 'sync-conflicts' is visible to EVERY role, including a cashier who
    // otherwise sees no More entries at all. Deliberate — a conflict notice is
    // filtered per row by the affected table's read gate, so a cashier whose
    // own unpushed sale is in conflict has to be able to reach it. Settings is
    // owner-only, so this is the only route by which they can.
    expect(visibleMoreRoutes(cashier).map((item) => item.key)).toEqual(['sync-conflicts']); expect(visibleMoreRoutes(manager).map((item) => item.key)).toEqual(['history','credit','expiry','cash','eod','report','devices','sync-conflicts']); expect(visibleMoreRoutes(owner).map((item) => item.key)).toEqual(['history','credit','expiry','cash','eod','report','expense','invoices','suppliers','staff','staff-sales','devices','sync-conflicts']); expect(visibleMoreRoutes(owner, true).map((item) => item.key)).toEqual(['history','credit','expiry','cash','eod','report','expense','invoices','suppliers','staff','staff-sales','multi-shop','devices','sync-conflicts']);
    // A2.3. Manager sees Devices and Staff does not, by ROLE — a Staff member
    // holding staff_manage must not reach it, which is why the entry is not
    // hung off that permission.
    expect(visibleMoreRoutes(cashier).map((item) => item.key)).not.toContain('devices'); });
  it('shows a cashier exactly what the owner granted in More, and nothing owner-only', () => {
    // Founder 2026-11-21: whatever the owner grants is reachable from More.
    const granted: Session = { ...cashier, permissions: { ...PERMISSION_PRESETS.cashier, credit_view: true, sale_history: true } };
    expect(visibleMoreRoutes(granted).map((item) => item.key)).toEqual(['history', 'credit', 'sync-conflicts']);
  });
  it('keeps the approved Owner Quick Links in one exact registry', () => {
    // Widened to string pairs: CatalogKey × Href is now too large a union for
    // TypeScript to infer an array literal over (TS2590). The values compared
    // are unchanged.
    expect(OWNER_QUICK_LINKS.map((item): [string, unknown] => [item.labelKey, item.href])).toEqual([
      ['sale', '/sale'],
      ['inventory', '/inventory'],
      ['credit', '/credit/credit-sales'],
      ['expense', '/expenses'],
      ['salesHistory', '/reports/sales-history'],
      ['expiry', '/inventory/expiry'],
      ['supplierInvoices', '/suppliers/invoices'],
      ['suppliers', '/suppliers/list'],
      ['report', '/reports/report'],
      ['staffManagement', '/staff/management'],
      ['staffSales', '/staff/sales-view'],
      ['dataExport', '/reports/data-export'],
      ['printer', '/settings/printer-settings'],
      ['settings', '/settings/settings'],
      ['plans', '/settings/plans'],
    ]);
  });
});
