import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { DM_Mono, Hind_Siliguri, Plus_Jakarta_Sans } from 'next/font/google';
import Link from 'next/link';
import './globals.css';
import { currentAdminSession } from '../lib/adminAuthz';
import { roleLabel } from '../lib/adminPresentation';
import AdminNavigation, { type NavigationGroup } from '../components/AdminNavigation';
import AppearanceControls from '../components/AppearanceControls';
import LanguageControl from '../components/LanguageControl';
import BrandMark from '../components/ui/BrandMark';
import Icon, { type IconName } from '../components/ui/Icon';
import { LOCALE_COOKIE, parseLocale } from '../i18n/locale';
import { createTranslator, type Translate } from '../i18n/translate';
import { APPEARANCE_COOKIE, appearanceAttributes, parseAppearance } from '../theme/appearance';

// W4-06. The shell shows WHO is signed in and offers the sign-out the shared
// Basic Auth credential never had (a browser cannot be told to forget one).
// The session read is OPTIONAL here: /login renders this layout too, and it
// must render for a visitor who has no session at all.

// CLAUDE.md rule 6: money renders in DM Mono, every other number in Plus
// Jakarta Sans. next/font gives each family a CSS VARIABLE that
// tailwind.config.ts binds to font-mono / font-sans, so no component ever
// hardcodes a font name.
const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plus-jakarta-sans',
  display: 'swap',
});

const dmMono = DM_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-dm-mono',
  display: 'swap',
});

// Bengali script (the mobile app's Bengali face). It sits AFTER the two Latin
// faces in both font stacks, so Latin letters and every digit still come from
// them and only Bengali letters and the taka sign fall through to this one.
//
// NOT PRELOADED, on purpose. A preload would fetch all eight files (four
// weights, two subsets) on every page, and in English mode at most one of them
// is used — for the word "বাংলা" on the language switch. Without the preload
// the browser fetches exactly the weights a page really draws, and `swap`
// shows the device's own Bengali face for the moment that takes.
const hindSiliguri = Hind_Siliguri({
  subsets: ['bengali', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-hind-siliguri',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  title: 'Muthoy Admin',
  description: 'Platform admin panel for Muthoy POS.',
  // Internal tool behind an auth gate — never worth indexing.
  robots: { index: false, follow: false },
};

// W4-07. Each link declares the permission its page REQUIRES, and the shell
// hides the ones this session cannot use. That is presentation, NOT the gate:
// the page itself calls requireAdminPermission as its first statement, so
// typing the URL directly is refused server-side regardless of what the nav
// shows.
//
// Batch 3 §4.3: the filter reads the session's EFFECTIVE permission set, not
// hasPermission(role). Asking the role would show a narrowed account links its
// assignment row has already taken away — every one of which the page would
// then refuse, which is a worse experience than not offering them.
// Batch 3 §8 set EXACTLY ELEVEN entries, one per page the brief names, and
// kept `/accounts` and `/payments` out on purpose.
//
// 2026-12-15, FOUNDER'S INSTRUCTION: one owner's pharmacies must show
// together, not as separate shops. So `/accounts` is now in the menu as
// "Owners", right after Dashboard, for every role holding accounts.read:
// TWELVE entries. This reverses the Batch 3 §8 decision for `/accounts` only
// (CLAUDE.md rule 11). `/payments` stays out: it is a real route that lost no
// functionality, the order-level view linked from Revenue & Billing (§8.4).
//
// 2026-12-08 redesign: the entries in five groups, each with a line icon.
// `alsoCurrentFor` only decides which entry is HIGHLIGHTED while a reader is on
// a page that has no entry of its own (a pharmacy's drill-down, the payment
// orders). It adds no link and grants nothing.
type NavGroupId = 'home' | 'business' | 'insight' | 'help' | 'control';

interface NavLinkDefinition {
  href: string;
  label: string;
  permission: string;
  group: NavGroupId;
  icon: IconName;
  alsoCurrentFor?: readonly string[];
}

const NAV_LINKS = [
  { href: '/', label: 'Dashboard', permission: 'shops.read', group: 'home', icon: 'dashboard' },
  { href: '/accounts', label: 'Owners', permission: 'accounts.read', group: 'business', icon: 'users' },
  { href: '/pharmacies', label: 'Pharmacies', permission: 'shops.read', group: 'business', icon: 'pharmacies', alsoCurrentFor: ['/shops'] },
  { href: '/subscriptions', label: 'Subscriptions', permission: 'subscriptions.read', group: 'business', icon: 'subscriptions' },
  { href: '/revenue', label: 'Revenue', permission: 'revenue.read', group: 'business', icon: 'income', alsoCurrentFor: ['/payments'] },
  { href: '/analytics', label: 'Analytics', permission: 'analytics.read', group: 'insight', icon: 'analytics' },
  { href: '/maps', label: 'Maps', permission: 'maps.read', group: 'insight', icon: 'maps' },
  { href: '/reports', label: 'Reports', permission: 'reports.read', group: 'insight', icon: 'reports' },
  { href: '/support', label: 'Support', permission: 'support.read', group: 'help', icon: 'support' },
  { href: '/admins', label: 'Admins', permission: 'admins.read', group: 'control', icon: 'admins' },
  { href: '/audit', label: 'Audit', permission: 'audit.read', group: 'control', icon: 'audit' },
  { href: '/settings', label: 'Settings', permission: 'settings.read', group: 'control', icon: 'settings' },
] as const satisfies readonly NavLinkDefinition[];

// The order the groups are drawn in. The first has no caption: it is home.
const NAV_GROUPS: readonly { id: NavGroupId; title: string | null }[] = [
  { id: 'home', title: null },
  { id: 'business', title: 'Business' },
  { id: 'insight', title: 'Insight' },
  { id: 'help', title: 'Help' },
  { id: 'control', title: 'Control' },
];

/**
 * The navigation this session may see, grouped and translated.
 *
 * Only strings cross into the client component that draws it: an address, a
 * word and an icon name per link. A group left with no link is dropped, so a
 * narrowed account never sees a caption with nothing under it.
 */
function navigationFor(permissions: readonly string[], t: Translate): NavigationGroup[] {
  const allowed: readonly NavLinkDefinition[] = NAV_LINKS.filter((link) =>
    permissions.includes(link.permission),
  );
  return NAV_GROUPS.map((group) => ({
    id: group.id,
    title: group.title === null ? null : t(group.title),
    links: allowed
      .filter((link) => link.group === group.id)
      .map((link) => ({
        href: link.href,
        label: t(link.label),
        icon: link.icon,
        alsoCurrentFor: link.alsoCurrentFor ?? [],
      })),
  })).filter((group) => group.links.length > 0);
}

interface SignedIn {
  username: string;
  role: string;
  /** Batch 3 §4.3: the EFFECTIVE set, so a narrowed account's nav narrows too. */
  permissions: readonly string[];
}

async function signedInAs(): Promise<SignedIn | null> {
  try {
    const session = await currentAdminSession();
    return {
      username: session.username,
      role: session.role,
      permissions: session.permissions,
    };
  } catch {
    // No session, an ended one, or an unconfigured panel. The middleware
    // decides what happens to the request; the shell just shows less.
    return null;
  }
}

interface AccountBlockProps {
  signedIn: SignedIn;
  t: Translate;
}

/**
 * Who is signed in, and the way out. Drawn twice — at the foot of the sidebar
 * and inside the small-screen menu — and only one of the two is ever visible.
 */
function AccountBlock({ signedIn, t }: AccountBlockProps) {
  // The first LETTER, not the first UTF-16 unit, so a Bengali name is not cut
  // in half.
  const initial = Array.from(signedIn.username.trim())[0] ?? '?';

  return (
    <>
      <div className="admin-account">
        <span aria-hidden="true" className="admin-avatar">{initial}</span>
        <span className="admin-account-text">
          <span className="admin-account-name">{signedIn.username}</span>
          <span className="admin-account-role">{t(roleLabel(signedIn.role))}</span>
          <Link href="/account/password" prefetch={false} className="admin-link text-xs">
            {t('Change password')}
          </Link>
        </span>
      </div>
      <form method="post" action="/api/admin/session">
        <input type="hidden" name="intent" value="logout" />
        <input type="hidden" name="username" value={signedIn.username} />
        <button
          type="submit"
          title={t('Ends this and your older sessions. Newer sign-ins remain active.')}
          className="admin-sign-out"
        >
          <Icon name="sign-out" size={18} />
          {t('Sign out')}
        </button>
      </form>
    </>
  );
}

interface RootLayoutProps {
  children: ReactNode;
}

export default async function RootLayout({ children }: RootLayoutProps) {
  const signedIn = await signedInAs();
  // The saved appearance and language are applied HERE, on the server: see
  // theme/appearance.ts for why nothing runs in the browser before hydration.
  const cookieStore = await cookies();
  const appearance = parseAppearance(cookieStore.get(APPEARANCE_COOKIE)?.value);
  const locale = parseLocale(cookieStore.get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);

  // Language first, then appearance: translucent chips on the green.
  const controls = (
    <div className="admin-strip-controls">
      <LanguageControl initial={locale} label={t('Language')} />
      <AppearanceControls
        initial={appearance}
        labels={{
          group: t('Appearance'),
          modes: { system: t('System'), day: t('Day'), night: t('Night') },
          titles: {
            system: t('Follow your device appearance'),
            day: t('Use day mode'),
            night: t('Use night mode'),
          },
        }}
      />
    </div>
  );

  const fonts = `${plusJakartaSans.variable} ${dmMono.variable} ${hindSiliguri.variable}`;

  if (signedIn === null) {
    // The sign-in world: one white card on the brand green, nothing else.
    return (
      <html lang={locale} {...appearanceAttributes(appearance)} className={fonts}>
        <body className="min-h-screen bg-canvas font-sans text-richBlack antialiased">
          <a href="#main-content" className="admin-skip-link">{t('Skip to content')}</a>
          <div className="admin-public-shell">
            <header className="admin-public-bar">{controls}</header>
            <div className="admin-public-card">
              <div className="admin-brand admin-public-brand">
                <BrandMark />
                <span className="admin-brand-text">
                  Muthoy Admin
                  <span className="admin-brand-caption">{t('Pharmacy platform')}</span>
                </span>
              </div>
              <main id="main-content" tabIndex={-1} className="admin-content">{children}</main>
            </div>
            <p className="admin-public-foot">Muthoy POS · {t('Bangladesh')}</p>
          </div>
        </body>
      </html>
    );
  }

  const groups = navigationFor(signedIn.permissions, t);
  const navigationLabel = t('Main navigation');

  return (
    <html lang={locale} {...appearanceAttributes(appearance)} className={fonts}>
      <body className="min-h-screen bg-canvas font-sans text-richBlack antialiased">
        <a href="#main-content" className="admin-skip-link">{t('Skip to content')}</a>
        <div className="admin-shell">
          {/* lg and wider: the white sidebar. Hidden below lg, where the green
              strip carries the brand and a menu instead. */}
          <aside className="admin-sidebar" aria-label={t('Sidebar')}>
            <Link href="/" prefetch={false} className="admin-brand">
              <BrandMark />
              <span className="admin-brand-text">
                Muthoy Admin
                <span className="admin-brand-caption">{t('Pharmacy platform')}</span>
              </span>
            </Link>
            <AdminNavigation label={navigationLabel} groups={groups} />
            <div className="admin-sidebar-foot">
              <AccountBlock signedIn={signedIn} t={t} />
            </div>
          </aside>
          <div className="admin-main">
            {/* The green strip. A page's own hero continues it without a seam. */}
            <header className="admin-topstrip">
              <Link href="/" prefetch={false} className="admin-brand">
                <BrandMark />
                <span className="admin-brand-text">Muthoy Admin</span>
              </Link>
              {/* Below lg the menu is a <details>: it opens with no JavaScript. */}
              <details className="admin-menu">
                <summary>
                  <Icon name="menu" size={18} className="admin-menu-open" />
                  <Icon name="x" size={18} className="admin-menu-close" />
                  {t('Menu')}
                </summary>
                <div className="admin-menu-panel">
                  <AdminNavigation label={navigationLabel} groups={groups} />
                  <div className="admin-menu-foot">
                    <AccountBlock signedIn={signedIn} t={t} />
                  </div>
                </div>
              </details>
              {controls}
            </header>
            <main id="main-content" tabIndex={-1} className="admin-content">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
