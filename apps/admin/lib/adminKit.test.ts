// 2026-12-08 redesign — the shell and the UI kit, rendered.
//
// The look of the kit lives in app/globals.css and is judged by eye. What is
// pinned here is everything a restyle must NOT move, because another test, the
// role-matrix harness or a screen reader relies on it:
//
//   - a metric's caption comes from the manifest and its figure is the very
//     next element (the route contract test reads figures that way);
//   - a refused page says so with role="alert", an empty one with
//     role="status", and neither borrows the other's role;
//   - a notice contains the ONE sentence it was handed and no other reason;
//   - a stored key (`past_due`, `read_only`) never reaches the page;
//   - status is never colour alone: every badge has an icon and a word;
//   - the navigation contains exactly the links it was given.

// This is a `.test.ts` file (the root vitest include collects `lib/**/*.test.ts`),
// so there is no JSX here and every element is built with `createElement`. The
// kit's components declare `children` as a REQUIRED prop, which the typed
// `createElement` only accepts inside the props object — hence this one rule.
/* eslint-disable react/no-children-prop */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import ActionButton from '../components/ActionButton';
import AdminNavigation, { type NavigationGroup } from '../components/AdminNavigation';
import AppearanceControls from '../components/AppearanceControls';
import AuditSourceNotice from '../components/AuditSourceNotice';
import DataTable from '../components/DataTable';
import DetailList from '../components/DetailList';
import ErrorNotice from '../components/ErrorNotice';
import LanguageControl from '../components/LanguageControl';
import { EmptyState, FilterForm, MetricTile, Pager } from '../components/PageParts';
import PageSkeleton from '../components/PageSkeleton';
import PharmacyTable from '../components/PharmacyTable';
import StatCard from '../components/StatCard';
import BrandMark from '../components/ui/BrandMark';
import Callout from '../components/ui/Callout';
import Card from '../components/ui/Card';
import ConfirmStep from '../components/ui/ConfirmStep';
import Disclosure from '../components/ui/Disclosure';
import UiEmptyState from '../components/ui/EmptyState';
import { clearHrefKeeping, FilterBar, FilterField, LinkTabs } from '../components/ui/FilterBar';
import Icon, { ICON_NAMES } from '../components/ui/Icon';
import KeyValueList from '../components/ui/KeyValueList';
import MoneySentence, { MONEY_SLOT } from '../components/ui/MoneySentence';
import OutcomeBanner from '../components/ui/OutcomeBanner';
import PageHero from '../components/ui/PageHero';
import PlanBadge from '../components/ui/PlanBadge';
import { isPresent } from '../components/ui/present';
import StatusBadge from '../components/ui/StatusBadge';
import { PrimaryCell, TableShell } from '../components/ui/Table';
import Timeline from '../components/ui/Timeline';
import { createTranslator, type Translate } from '../i18n/translate';
import { pageMeta, rangeSpec } from './adminFilters';
import { ADMIN_FORM_PATHS } from './adminFormPaths';
import { ADMIN_METRICS, requireMetric } from './adminMetrics';
import {
  DATA_FAILED_SENTENCE,
  FORBIDDEN_SENTENCE,
  NOT_CONFIGURED_SENTENCE,
  SESSION_ENDED_SENTENCE,
  UNEXPECTED_SENTENCE,
} from './adminPresentation';

// The address the browser is on, for the one component that reads it.
const browser = vi.hoisted(() => ({ pathname: '/' }));

// A plain anchor that keeps its attributes. `next/link` wants the router
// context a real request supplies.
vi.mock('next/link', async () => {
  const react = await import('react');
  return {
    default: (props: Record<string, unknown>) =>
      react.createElement(
        'a',
        Object.fromEntries(
          Object.entries(props).filter(([name]) => !['children', 'prefetch', 'onClick'].includes(name)),
        ),
        props.children as ReactNode,
      ),
  };
});

vi.mock('next/navigation', () => ({
  usePathname: () => browser.pathname,
  useRouter: () => ({ refresh: () => undefined }),
}));

const BENGALI = createTranslator('bn');
const BENGALI_DIGIT = /[০-৯]/;

const FIXED_SENTENCES = [
  SESSION_ENDED_SENTENCE,
  FORBIDDEN_SENTENCE,
  NOT_CONFIGURED_SENTENCE,
  DATA_FAILED_SENTENCE,
  UNEXPECTED_SENTENCE,
] as const;

const html = (element: ReactElement): string => renderToStaticMarkup(element);
const count = (text: string, part: string): number => text.split(part).length - 1;
/** The opening <form …> tag of a piece of markup, attributes in whatever order. */
const formTag = (markup: string): string => /<form\b[^>]*>/.exec(markup)?.[0] ?? '';

// ───────────────────────────────────────────────────────────────────── icons

describe('the icon set', () => {
  test('every icon is a decorative line drawing by default', () => {
    expect(ICON_NAMES.length).toBeGreaterThan(40);
    expect(new Set(ICON_NAMES).size).toBe(ICON_NAMES.length);
    for (const name of ICON_NAMES) {
      const markup = html(createElement(Icon, { name }));
      expect(markup).toContain('aria-hidden="true"');
      expect(markup).toContain('viewBox="0 0 24 24"');
      expect(markup).toContain('stroke="currentColor"');
      expect(markup).toContain('<path');
      expect(markup).not.toContain('role="img"');
    }
  });

  test('an icon that stands alone is a labelled image', () => {
    const markup = html(createElement(Icon, { name: 'lock', title: 'Locked' }));
    expect(markup).toContain('role="img"');
    expect(markup).toContain('aria-label="Locked"');
    expect(markup).not.toContain('aria-hidden');
  });

  test('size and an extra class are applied', () => {
    const markup = html(createElement(Icon, { name: 'menu', size: 18, className: 'admin-menu-open' }));
    expect(markup).toContain('width="18"');
    expect(markup).toContain('height="18"');
    expect(markup).toContain('class="admin-icon admin-menu-open"');
  });

  test('every icon the navigation names exists', () => {
    const layout = readFileSync(join(import.meta.dirname, '..', 'app', 'layout.tsx'), 'utf8');
    const named = [...layout.matchAll(/icon: '([a-z-]+)'/g)].map((match) => match[1] ?? '');
    // Twelve since 2026-12-15: "Owners" (/accounts, the `users` icon).
    expect(named).toHaveLength(12);
    expect(new Set(named).size).toBe(12);
    for (const name of named) expect(ICON_NAMES as readonly string[]).toContain(name);
  });

  test('the brand mark is decoration too', () => {
    const markup = html(createElement(BrandMark, {}));
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('class="admin-brand-mark"');
    expect(html(createElement(BrandMark, { className: 'extra' }))).toContain('class="admin-brand-mark extra"');
  });
});

// ─────────────────────────────────────────────────────────── hero and cards

describe('isPresent (an optional slot was given something)', () => {
  test('nothing, null, false and an empty string are absent', () => {
    for (const absent of [undefined, null, false, '']) expect(isPresent(absent)).toBe(false);
  });

  test('zero and any text or element are present', () => {
    expect(isPresent(0)).toBe(true);
    expect(isPresent('0')).toBe(true);
    expect(isPresent(createElement('span'))).toBe(true);
  });
});

describe('PageHero', () => {
  test('holds the one h1 of the page, in a header', () => {
    const markup = html(createElement(PageHero, { title: 'Pharmacies' }));
    expect(markup.startsWith('<header class="admin-hero" data-lift="on">')).toBe(true);
    expect(count(markup, '<h1')).toBe(1);
    expect(markup).toContain('<h1 class="admin-hero-title">Pharmacies</h1>');
  });

  test('an empty optional slot leaves no wrapper behind', () => {
    const markup = html(
      createElement(PageHero, { title: 'Pharmacies', eyebrow: '', lead: null, meta: false, actions: undefined }),
    );
    for (const absent of ['admin-eyebrow', 'admin-hero-lead', 'admin-hero-meta', 'admin-hero-actions', 'admin-hero-back']) {
      expect(markup).not.toContain(absent);
    }
  });

  test('every slot that is given is drawn, in reading order', () => {
    const markup = html(
      createElement(PageHero, {
        title: 'Rahim Pharmacy',
        eyebrow: 'Pharmacy',
        lead: 'Registered in Dhaka.',
        meta: 'Active',
        actions: createElement('a', { href: '/x' }, 'Open'),
        back: { href: '/pharmacies', label: 'All pharmacies' },
      }),
    );
    const order = ['All pharmacies', 'Pharmacy</p>', '<h1', 'Registered in Dhaka.', 'Active', 'Open'].map(
      (part) => markup.indexOf(part),
    );
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(markup).toContain('<a href="/pharmacies" class="admin-hero-back">');
  });

  test('lift can be switched off', () => {
    expect(html(createElement(PageHero, { title: 'x', lift: false }))).toContain('data-lift="off"');
  });
});

describe('Card', () => {
  test('a card with nothing but a body has no heading row', () => {
    const markup = html(createElement(Card, { children: 'Body' }));
    expect(markup).toBe('<section class="admin-card"><div class="admin-card-body">Body</div></section>');
  });

  test('the title is an h2, or an h3 when asked', () => {
    expect(html(createElement(Card, { title: 'Plan', children: 'x' }))).toContain(
      '<h2 class="admin-card-title">Plan</h2>',
    );
    expect(html(createElement(Card, { title: 'Plan', level: 3, children: 'x' }))).toContain(
      '<h3 class="admin-card-title">Plan</h3>',
    );
  });

  test('it is named by its title only when both an id and a title are given', () => {
    expect(html(createElement(Card, { title: 'Plan', id: 'plan', children: 'x' }))).toContain(
      'aria-labelledby="plan"',
    );
    expect(html(createElement(Card, { id: 'plan', children: 'x' }))).not.toContain('aria-labelledby');
    expect(html(createElement(Card, { title: 'Plan', children: 'x' }))).not.toContain('aria-labelledby');
  });

  test('flush and interactive are a data attribute and a class', () => {
    expect(html(createElement(Card, { flush: true, children: 'x' }))).toContain('data-flush="on"');
    expect(html(createElement(Card, { children: 'x' }))).not.toContain('data-flush');
    expect(html(createElement(Card, { interactive: true, children: 'x' }))).toContain(
      'class="admin-card admin-lift"',
    );
  });

  test('description, action and icon each appear when given', () => {
    const markup = html(
      createElement(Card, {
        title: 'Plan',
        description: 'What the pharmacy pays for.',
        action: createElement('a', { href: '/x' }, 'Change'),
        icon: 'subscriptions',
        tone: 'info',
        children: 'x',
      }),
    );
    expect(markup).toContain('<p class="admin-card-sub">What the pharmacy pays for.</p>');
    expect(markup).toContain('<div class="admin-card-action"><a href="/x">Change</a></div>');
    expect(markup).toContain('<span class="admin-icon-square" data-tone="info">');
  });
});

// ───────────────────────────────────────────────────────────── badges, notes

describe('StatusBadge', () => {
  test('a stored key is shown as a word with an icon, never raw', () => {
    const markup = html(createElement(StatusBadge, { status: 'past_due' }));
    expect(markup).toContain('data-tone="attention"');
    expect(markup).toContain('<svg');
    expect(markup).toContain('Past due');
    expect(markup).not.toContain('past_due');
  });

  test('a key nobody has a word for is spaced out, and neutral', () => {
    const markup = html(createElement(StatusBadge, { status: 'sync_stalled' }));
    expect(markup).toContain('Sync stalled');
    expect(markup).not.toContain('sync_stalled');
    expect(markup).toContain('data-tone="neutral"');
  });

  test('your own word and tone win, and still get an icon', () => {
    const markup = html(createElement(StatusBadge, { tone: 'good', label: 'All clear' }));
    expect(markup).toContain('data-tone="good"');
    expect(markup).toContain('All clear');
    expect(markup).toContain('<svg');
  });

  test('with nothing to go on it says Unknown', () => {
    expect(html(createElement(StatusBadge, {}))).toContain('Unknown');
  });

  test('Bengali words, the same tones', () => {
    const markup = html(createElement(StatusBadge, { status: 'expired', t: BENGALI }));
    expect(markup).toContain('data-tone="problem"');
    expect(markup).toContain(BENGALI('Expired'));
    expect(markup).not.toContain('Expired');
  });
});

describe('PlanBadge', () => {
  test.each(['free', 'pro', 'ultra'])('%s keeps its own style key', (tier) => {
    expect(html(createElement(PlanBadge, { tier }))).toContain('data-plan="' + tier + '"');
  });

  test('the word is the plan name, never the key', () => {
    expect(html(createElement(PlanBadge, { tier: 'ultra' }))).toContain('Ultra');
    const unknown = html(createElement(PlanBadge, { tier: 'enterprise_plus' }));
    expect(unknown).toContain('data-plan="other"');
    expect(unknown).toContain('Enterprise plus');
    expect(unknown).not.toContain('enterprise_plus');
  });
});

describe('Callout and OutcomeBanner', () => {
  test('a callout announces nothing unless told to', () => {
    const markup = html(createElement(Callout, { children: 'Good to know.' }));
    expect(markup).not.toContain('role=');
    expect(markup).toContain('data-tone="info"');
    expect(markup).toContain('Good to know.');
  });

  test('`success` is the good tone, and a role is passed through', () => {
    const markup = html(createElement(Callout, { tone: 'success', role: 'status', title: 'Saved', children: 'x' }));
    expect(markup).toContain('data-tone="good"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain('<p class="admin-callout-title">Saved</p>');
  });

  test('a failed outcome is an alert; every other outcome is a status', () => {
    expect(html(createElement(OutcomeBanner, { tone: 'problem', title: 'Not saved.' }))).toContain('role="alert"');
    for (const tone of ['success', 'good', 'attention', 'info'] as const) {
      const markup = html(createElement(OutcomeBanner, { tone, title: 'Done.' }));
      expect(markup).toContain('role="status"');
      expect(markup).not.toContain('role="alert"');
    }
    expect(html(createElement(OutcomeBanner, { tone: 'success', title: 'Done.' }))).toContain('data-tone="good"');
  });
});

describe('ConfirmStep and Disclosure (no JavaScript, built on <details>)', () => {
  test('the real form sits behind the first click, after the consequence', () => {
    const markup = html(
      createElement(ConfirmStep, {
        label: 'End subscription',
        consequence: 'The pharmacy keeps access until the paid period ends.',
        tone: 'danger',
        children: createElement('form', { method: 'post', action: '/api/x' }),
      }),
    );
    expect(markup.startsWith('<details class="admin-confirm" data-tone="danger">')).toBe(true);
    expect(markup).not.toMatch(/<details[^>]* open/);
    expect(markup).toContain('<summary class="admin-button" data-variant="danger">');
    expect(markup).toContain('End subscription');
    expect(markup).toContain('Cancel');
    expect(markup.indexOf('The pharmacy keeps access')).toBeLessThan(markup.indexOf('<form'));
    expect(markup.indexOf('</summary>')).toBeLessThan(markup.indexOf('<form'));
  });

  test('a disclosure is closed by default and its content is in the page either way', () => {
    const closed = html(createElement(Disclosure, { summary: 'Technical details', children: 'Row id 42' }));
    expect(closed).not.toMatch(/<details[^>]* open/);
    expect(closed).toContain('Row id 42');
    expect(closed).toContain('data-variant="boxed"');
    const open = html(
      createElement(Disclosure, { summary: 'Show numbers', open: true, variant: 'plain', children: 'x' }),
    );
    expect(open).toMatch(/<details[^>]* open/);
    expect(open).toContain('data-variant="plain"');
  });
});

describe('EmptyState', () => {
  test('is a status with a drawing and the sentence', () => {
    const markup = html(createElement(UiEmptyState, { message: 'No pharmacy has registered yet.' }));
    expect(markup).toContain('role="status"');
    expect(markup).toContain('data-art="on"');
    expect(markup).toContain('<svg viewBox="0 0 120 88" aria-hidden="true"');
    expect(markup).toContain('<p class="admin-empty-lead">No pharmacy has registered yet.</p>');
    expect(markup).not.toContain('role="alert"');
  });

  test.each(['empty', 'search', 'clear', 'locked', 'chart'] as const)('the %s drawing renders', (illustration) => {
    const markup = html(createElement(UiEmptyState, { message: 'x', illustration }));
    expect(count(markup, '<svg')).toBe(1);
    expect(markup).toMatch(/admin-art-(fill|line)/);
  });

  test('`none` drops the drawing for a small empty spot', () => {
    const markup = html(createElement(UiEmptyState, { message: 'x', illustration: 'none' }));
    expect(markup).toContain('data-art="off"');
    expect(markup).not.toContain('<svg');
  });

  test('a headline, more detail and a next step appear when given', () => {
    const markup = html(
      createElement(UiEmptyState, {
        title: 'All clear',
        message: 'No case is waiting.',
        action: createElement('a', { href: '/' }, 'Go back'),
        children: 'More detail.',
      }),
    );
    expect(markup).toContain('<p class="admin-empty-title">All clear</p>');
    expect(markup).toContain('<p class="admin-empty-text">No case is waiting.</p>');
    expect(markup).toContain('<div class="admin-empty-text">More detail.</div>');
    expect(markup).toContain('<div class="admin-empty-action"><a href="/">Go back</a></div>');
  });

  test('the PageParts name is the same component', () => {
    expect(html(createElement(EmptyState, { message: 'Nothing matched this search.' }))).toBe(
      html(createElement(UiEmptyState, { message: 'Nothing matched this search.' })),
    );
  });
});

describe('Timeline and KeyValueList', () => {
  test('a timeline is an ordered list; every dot has an icon', () => {
    const markup = html(
      createElement(Timeline, {
        label: 'Activity',
        items: [
          { id: 'a', title: 'Trial started', time: '8 Dec 2026', tone: 'good' },
          { id: 'b', title: 'Payment failed', body: 'The bank declined it.', tone: 'problem' },
          { id: 'c', title: 'Note added' },
        ],
      }),
    );
    expect(markup.startsWith('<ol class="admin-timeline" aria-label="Activity">')).toBe(true);
    expect(count(markup, '<li')).toBe(3);
    expect(count(markup, '<svg')).toBe(3);
    expect(markup).toContain('data-tone="neutral"');
    expect(markup).toContain('<p class="admin-timeline-time">8 Dec 2026</p>');
    expect(count(markup, 'admin-timeline-time')).toBe(1);
    expect(count(markup, 'admin-timeline-body')).toBe(1);
  });

  test('a money value is set in the money face, and only that one', () => {
    const markup = html(
      createElement(KeyValueList, {
        columns: 1,
        items: [
          { id: 'plan', label: 'Plan', value: 'Pro' },
          { id: 'paid', label: 'Paid', value: '৳ 500.00', isMoney: true, wide: true },
        ],
      }),
    );
    expect(markup.startsWith('<dl class="admin-kv" data-columns="1">')).toBe(true);
    expect(markup).toContain('<dd>Pro</dd>');
    expect(markup).toContain('<div data-wide="on"><dt>Paid</dt><dd class="font-mono">৳ 500.00</dd></div>');
    expect(count(markup, 'font-mono')).toBe(1);
  });

  test('DetailList keeps the same rule', () => {
    const markup = html(
      createElement(DetailList, {
        items: [
          { label: 'Owner', value: 'Rahim' },
          { label: 'Paid', value: '৳ 500.00', isMoney: true },
        ],
      }),
    );
    expect(markup.startsWith('<dl class="admin-card admin-kv">')).toBe(true);
    expect(count(markup, 'font-mono')).toBe(1);
  });
});

// ───────────────────────────────────────────────────────────────── controls

describe('ActionButton', () => {
  test('is a plain POST form with one hidden field', () => {
    const markup = html(
      createElement(ActionButton, {
        action: ADMIN_FORM_PATHS.updateSupportCase,
        fieldName: 'caseId',
        fieldValue: 'case-1',
        label: 'Retry',
      }),
    );
    // React writes a form's attributes in its own order: read the tag, not a string.
    const form = formTag(markup);
    expect(form).toContain('method="post"');
    expect(form).toContain('action="' + ADMIN_FORM_PATHS.updateSupportCase + '"');
    expect(count(markup, '<form')).toBe(1);
    expect(markup).toContain('<input type="hidden" name="caseId" value="case-1"/>');
    expect(markup).toContain('<button type="submit" class="admin-button" data-variant="secondary">Retry</button>');
    expect(markup).not.toContain('admin-field-hint');
  });

  test('a variant, an icon and a hint are optional extras', () => {
    const markup = html(
      createElement(ActionButton, {
        action: ADMIN_FORM_PATHS.updateSupportCase,
        fieldName: 'caseId',
        fieldValue: 'case-1',
        label: 'Remove',
        variant: 'danger',
        icon: 'x',
        hint: 'This cannot be undone.',
      }),
    );
    expect(markup).toContain('data-variant="danger"');
    expect(markup).toContain('<svg');
    expect(markup).toContain('<span class="admin-field-hint">This cannot be undone.</span>');
  });
});

describe('the filter row', () => {
  test('is a GET form, so every filtered view is an address', () => {
    const markup = html(
      createElement(FilterForm, {
        search: { value: 'rahim', label: 'Search', placeholder: 'Name or phone' },
        selects: [
          {
            name: 'status',
            label: 'Status',
            value: 'active',
            options: [
              { value: '', label: 'Any' },
              { value: 'active', label: 'Active' },
            ],
          },
        ],
        range: { from: '2026-12-01', to: '2026-12-08' },
        hidden: { sort: 'registered_desc' },
      }),
    );
    expect(markup.startsWith('<form ')).toBe(true);
    const form = formTag(markup);
    expect(form).toContain('method="get"');
    expect(form).toContain('class="admin-filter"');
    expect(form).toContain('aria-label="Filters"');
    // No `action`: the form submits to the address the reader is already on.
    expect(form).not.toContain('action=');
    expect(markup).toContain('<input type="hidden" name="sort" value="registered_desc"/>');
    const search = /<input type="search"[^>]*>/.exec(markup)?.[0] ?? '';
    for (const attribute of ['name="search"', 'placeholder="Name or phone"', 'value="rahim"']) {
      expect(search).toContain(attribute);
    }
    expect(search.toLowerCase()).toContain('maxlength="120"');
    expect(markup).toContain('<select name="status">');
    expect(markup).toContain('<option value="active" selected="">Active</option>');
    expect(markup).toContain('<input type="date" name="from" value="2026-12-01"/>');
    expect(markup).toContain('<input type="date" name="to" value="2026-12-08"/>');
  });

  test('the page number is never carried forward: a new filter starts at page one', () => {
    const markup = html(createElement(FilterForm, { search: { value: '', label: 'Search', placeholder: '' } }));
    expect(markup).not.toContain('name="page"');
    expect(markup).not.toContain('type="date"');
  });

  test('Apply submits; Clear is a link that empties the address', () => {
    const markup = html(createElement(FilterForm, { title: 'Filter pharmacies' }));
    expect(markup).toContain('aria-label="Filter pharmacies"');
    expect(markup).toMatch(/<button type="submit" class="admin-button" data-variant="primary">.*Apply<\/button>/);
    expect(markup).toContain('<a href="?" class="admin-button" data-variant="ghost">Clear</a>');
  });

  // /reports keeps the chosen report as a hidden field; Clear must drop the
  // dates and the status but stay on that report, not fall back to the chooser.
  test('Clear keeps the hidden fields (the chosen report), and drops only the filters', () => {
    const markup = html(
      createElement(FilterForm, {
        hidden: { reportId: 'refund_net_pharmacy_sales' },
        range: { from: '2026-12-01', to: '2026-12-08' },
      }),
    );
    expect(markup).toContain('<a href="?reportId=refund_net_pharmacy_sales" class="admin-button" data-variant="ghost">Clear</a>');
    expect(clearHrefKeeping({})).toBe('?');
    expect(clearHrefKeeping({ reportId: 'a b&c', pageSize: '50' })).toBe('?reportId=a+b%26c&pageSize=50');
  });

  test('every control is inside its own label', () => {
    const markup = html(
      createElement(FilterBar, {
        label: 'Filter cases',
        children: createElement(FilterField, {
          label: 'Status',
          wide: true,
          children: createElement('select', { name: 'status' }),
        }),
      }),
    );
    expect(markup).toContain(
      '<label class="admin-field" data-wide="on"><span class="admin-field-label">Status</span><select name="status"></select></label>',
    );
  });

  test('link tabs mark the current choice and show a count', () => {
    const markup = html(
      createElement(LinkTabs, {
        label: 'Plan',
        tabs: [
          { href: '?', label: 'All', isCurrent: true, count: '12' },
          { href: '?plan=pro', label: 'Pro', isCurrent: false },
        ],
      }),
    );
    expect(markup).toContain('role="group" aria-label="Plan"');
    expect(markup).toContain('<a href="?" class="admin-tab" aria-current="true">All<span class="admin-tab-count">12</span></a>');
    expect(markup).toContain('<a href="?plan=pro" class="admin-tab">Pro</a>');
  });
});

describe('MoneySentence', () => {
  test('puts the amount in the money font, wherever the translation places it', () => {
    const en = createTranslator('en')('Best month: {month}, with {amount} received.', { month: 'Nov 2026', amount: MONEY_SLOT });
    expect(html(createElement(MoneySentence, { sentence: en, amount: '৳1,234.00' }))).toBe(
      'Best month: Nov 2026, with <span class="font-mono">৳1,234.00</span> received.',
    );
    expect(html(createElement(MoneySentence, { sentence: MONEY_SLOT + ' first', amount: '৳5.00' }))).toBe(
      '<span class="font-mono">৳5.00</span> first',
    );
    expect(html(createElement(MoneySentence, { sentence: 'No amount here.', amount: '৳5.00' }))).toBe('No amount here.');
  });

  // 2026-12-15: several amounts, each handed in by its placeholder's name.
  const COMPOSITION = 'All shops · {date} (Asia/Dhaka) · gross {gross} less refunds {refunds}';
  const AMOUNTS = { gross: '৳500.00', refunds: '৳100.00' };
  const mono = (amount: string): string => '<span class="font-mono">' + amount + '</span>';

  test('several amounts: each in the money font in its OWN place, the date and the words not', () => {
    // `t` is given the date only, so it leaves {gross} and {refunds} as written.
    const en = createTranslator('en')(COMPOSITION, { date: '2026-12-15' });
    expect(html(createElement(MoneySentence, { sentence: en, amounts: AMOUNTS }))).toBe(
      'All shops · 2026-12-15 (Asia/Dhaka) · gross ' + mono('৳500.00') + ' less refunds ' + mono('৳100.00'),
    );
    // A translation that names the refunds FIRST still pairs each word with its own amount.
    expect(html(createElement(MoneySentence, { sentence: 'refunds {refunds}, gross {gross}', amounts: AMOUNTS }))).toBe(
      'refunds ' + mono('৳100.00') + ', gross ' + mono('৳500.00'),
    );
    // The Bengali sentence, in the dictionary's own order, with Latin digits.
    const bn = BENGALI(COMPOSITION, { date: '2026-12-15' });
    expect(bn).not.toBe(COMPOSITION);
    const markup = html(createElement(MoneySentence, { sentence: bn, amounts: AMOUNTS }));
    expect(markup).toBe(
      BENGALI(COMPOSITION, { date: '2026-12-15', gross: mono('৳500.00'), refunds: mono('৳100.00') }),
    );
    expect(markup).not.toMatch(BENGALI_DIGIT);
    // Only the two amounts are in the money face.
    expect([...markup.matchAll(/<span class="font-mono">([^<]*)<\/span>/g)].map((match) => match[1])).toEqual([
      '৳500.00',
      '৳100.00',
    ]);
  });

  test('several amounts: a placeholder with no figure stays as written, a repeated one is filled twice', () => {
    expect(html(createElement(MoneySentence, { sentence: 'On {date}: {gross}', amounts: { gross: '৳1.00' } }))).toBe(
      'On {date}: ' + mono('৳1.00'),
    );
    expect(html(createElement(MoneySentence, { sentence: '{gross} and {gross}.', amounts: { gross: '৳2.00' } }))).toBe(
      mono('৳2.00') + ' and ' + mono('৳2.00') + '.',
    );
    // A name every object inherits is not a figure.
    expect(html(createElement(MoneySentence, { sentence: 'x {constructor} y', amounts: {} }))).toBe('x {constructor} y');
  });
});

describe('Pager', () => {
  const pager = (page: number, total: number, t?: Translate): string =>
    html(
      createElement(Pager, {
        meta: pageMeta(rangeSpec({ page, pageSize: 25 }), total),
        params: { search: 'a' },
        noun: 'pharmacies',
        t,
      }),
    );

  test('nothing to page through, nothing rendered', () => {
    expect(pager(1, 0)).toBe('');
  });

  test('the first page: the exact count, no way back, a way forward', () => {
    const markup = pager(1, 60);
    expect(markup.startsWith('<nav aria-label="Pagination" class="admin-pager">')).toBe(true);
    expect(markup).toContain('<p class="tabular-nums">Showing 1–25 of 60 pharmacies</p>');
    expect(markup).toContain('Page 1 of 3');
    expect(markup).toMatch(/<span aria-disabled="true"><svg.*?<\/svg>Previous<\/span>/);
    expect(markup).toMatch(/<a href="\?search=a&amp;page=2" rel="next">Next<svg/);
    expect(markup).not.toContain('rel="prev"');
  });

  test('a middle page links both ways and keeps every filter', () => {
    const markup = pager(2, 60);
    expect(markup).toContain('Showing 26–50 of 60 pharmacies');
    expect(markup).toContain('<a href="?search=a&amp;page=1" rel="prev">');
    expect(markup).toContain('<a href="?search=a&amp;page=3" rel="next">');
    expect(markup).not.toContain('aria-disabled');
  });

  test('the last page stops at the real total', () => {
    const markup = pager(3, 60);
    expect(markup).toContain('Showing 51–60 of 60 pharmacies');
    expect(markup).toContain('Page 3 of 3');
    expect(markup).toMatch(/<span aria-disabled="true">Next<svg/);
    expect(markup).not.toContain('rel="next"');
  });

  test('large counts are grouped, with Latin digits in both languages', () => {
    expect(pager(41, 2000)).toContain('Showing 1,001–1,025 of 2,000 pharmacies');
    const bengali = pager(41, 2000, BENGALI);
    for (const figure of ['1,001', '1,025', '2,000', '41', '80']) expect(bengali).toContain(figure);
    expect(bengali).not.toMatch(BENGALI_DIGIT);
    expect(bengali).not.toContain('Showing');
  });
});

// ──────────────────────────────────────────────────────────────────── tables

describe('tables', () => {
  interface Row {
    id: string;
    name: string;
    paid: string;
  }
  const ROWS: readonly Row[] = [
    { id: 'a', name: 'Rahim Pharmacy', paid: '৳ 500.00' },
    { id: 'b', name: 'Karim Drug House', paid: '৳ 0.00' },
  ];
  const table = (rows: readonly Row[], label?: string): string =>
    html(
      DataTable<Row>({
        columns: [
          { heading: 'Pharmacy', cell: (row) => row.name },
          { heading: 'Paid', cell: (row) => row.paid, isMoney: true, align: 'right' },
          { heading: 'Money on the left', cell: (row) => row.paid, isMoney: true },
        ],
        rows,
        rowKey: (row) => row.id,
        emptyMessage: 'No payment has been recorded yet.',
        label,
      }),
    );

  test('an empty table is a status sentence, not an empty grid', () => {
    const markup = table([]);
    expect(markup).toContain('role="status"');
    expect(markup).toContain('No payment has been recorded yet.');
    expect(markup).not.toContain('<table');
    expect(markup).not.toContain('role="alert"');
  });

  test('a filled table is a labelled, keyboard-scrollable region', () => {
    const markup = table(ROWS, 'Payments');
    expect(markup.startsWith('<div class="admin-table-scroll" role="region" aria-label="Payments" tabindex="0">')).toBe(true);
    expect(table(ROWS)).toContain('aria-label="Table results"');
    expect(count(markup, '<tr>')).toBe(3);
  });

  test('every heading has a scope; numbers sit right; money is in the money face', () => {
    const markup = table(ROWS);
    expect(count(markup, '<th scope="col"')).toBe(3);
    expect(markup).toContain('<th scope="col" class="admin-num">Paid</th>');
    expect(markup).toContain('<td class="admin-num font-mono">৳ 500.00</td>');
    expect(markup).toContain('<td class="font-mono">৳ 500.00</td>');
    expect(markup).toContain('<td>Rahim Pharmacy</td>');
  });

  test('the hand-built table shell is the same region', () => {
    const markup = html(
      createElement(TableShell, {
        label: 'Pharmacies',
        children: createElement(
          'tbody',
          null,
          createElement(
            'tr',
            null,
            createElement(
              'td',
              null,
              createElement(PrimaryCell, { title: 'Rahim Pharmacy', sub: 'Dhaka', href: '/shops/a' }),
            ),
            createElement('td', null, createElement(PrimaryCell, { title: 'No link' })),
          ),
        ),
      }),
    );
    expect(markup).toContain('role="region" aria-label="Pharmacies" tabindex="0"');
    expect(markup).toContain('<a href="/shops/a" class="admin-cell-primary">Rahim Pharmacy</a><span class="admin-cell-sub">Dhaka</span>');
    expect(markup).toContain('<span class="admin-cell-primary">No link</span>');
  });

  test('the pharmacy table links each name and shows plan and status as words', () => {
    const markup = html(
      createElement(PharmacyTable, {
        pharmacies: [
          {
            id: 'shop-1',
            name: 'Rahim Pharmacy',
            phone: '+8801700000000',
            registeredAt: '2026-12-01T06:00:00Z',
            plan: 'pro',
            commercialStatus: 'read_only',
          },
          {
            id: 'shop-2',
            name: 'Karim Drug House',
            phone: '+8801800000000',
            registeredAt: '2026-12-02T06:00:00Z',
            plan: '  ',
            commercialStatus: 'active',
          },
        ],
      }),
    );
    expect(markup).toContain('<a href="/shops/shop-1" class="admin-cell-primary">Rahim Pharmacy</a>');
    expect(markup).toContain('data-plan="pro"');
    expect(markup).toContain('Read-only');
    expect(markup).not.toContain('read_only');
    // A blank plan is a dash, never a plan name the panel made up.
    expect(count(markup, 'class="admin-plan"')).toBe(1);
    expect(markup).toContain('<td>—</td>');
    expect(count(markup, '<th scope="col">')).toBe(5);
  });

  test('with no pharmacies it says so', () => {
    const markup = html(createElement(PharmacyTable, { pharmacies: [] }));
    expect(markup).toContain('role="status"');
    expect(markup).toContain('No pharmacies have registered yet.');
    expect(markup).not.toContain('<table');
  });
});

// ─────────────────────────────────────────────────────────────── metric tile

describe('MetricTile', () => {
  const PAID_NOW = requireMetric('currently_paid_entitlements');
  const MONEY = ADMIN_METRICS.find((metric) => metric.unit === 'paisa');

  test('the figure is the element right after the caption, for every metric', () => {
    for (const metric of ADMIN_METRICS) {
      const markup = html(createElement(MetricTile, { metric, value: '1,234' }));
      expect(markup).toContain(
        '<p class="admin-metric-caption text-sm text-midGray">' + metric.label + '</p>'
          + '<p class="admin-metric-value tabular-nums ' + (metric.unit === 'paisa' ? 'font-mono' : 'font-sans') + '">1,234</p>',
      );
    }
  });

  test('the route contract test can still read a figure off the page', () => {
    const markup = html(createElement(MetricTile, { metric: PAID_NOW, value: '7', icon: 'subscriptions', href: '/subscriptions' }));
    const match = /Owners on a paid plan now, including admin-given plans<\/p>[\s\S]*?tabular-nums[^>]*>(\d+)</.exec(markup);
    expect(match?.[1]).toBe('7');
  });

  test('money is in the money face and a count is not (CLAUDE.md rule 6)', () => {
    expect(MONEY).toBeDefined();
    if (MONEY === undefined) return;
    const money = html(createElement(MetricTile, { metric: MONEY, value: '৳ 1,200.00' }));
    expect(money).toContain('font-mono');
    expect(money).not.toContain('font-sans');
    const plain = html(createElement(MetricTile, { metric: PAID_NOW, value: '7' }));
    expect(plain).toContain('font-sans');
    expect(plain).not.toContain('font-mono');
  });

  test('a hand-written translator cannot put its own caption on the tile', () => {
    const impostor: Translate = () => 'Profit';
    const markup = html(
      createElement(MetricTile, { metric: PAID_NOW, value: '7', isHidden: true, details: 'The rule.', t: impostor }),
    );
    expect(markup).toContain('>Owners on a paid plan now, including admin-given plans</p>');
    expect(markup).toContain('Hidden for privacy');
    expect(markup).toContain('What counts here?');
    expect(markup).not.toContain('Profit');
  });

  test('in Bengali the caption is the dictionary entry and the figure is untouched', () => {
    const markup = html(createElement(MetricTile, { metric: PAID_NOW, value: '1,234', isHidden: true, t: BENGALI }));
    expect(markup).toContain('>' + BENGALI(PAID_NOW.label) + '</p>');
    expect(markup).not.toContain('Owners on a paid plan now, including admin-given plans');
    expect(markup).toContain('>1,234</p>');
    expect(markup).toContain(BENGALI('Hidden for privacy'));
    expect(markup).not.toMatch(BENGALI_DIGIT);
  });

  test('the privacy line appears only when the figure is withheld, and never says why', () => {
    const shown = html(createElement(MetricTile, { metric: PAID_NOW, value: '7' }));
    expect(shown).not.toContain('Hidden for privacy');
    expect(shown).not.toContain('admin-metric-hidden');
    const hidden = html(createElement(MetricTile, { metric: PAID_NOW, value: '—', isHidden: true }));
    expect(hidden).toContain('<p class="admin-metric-hidden">');
    expect(hidden).toContain('Hidden for privacy');
    expect(hidden).not.toContain('title=');
  });

  test('a linked tile is one link, and the counting rule stays outside it', () => {
    const markup = html(
      createElement(MetricTile, { metric: PAID_NOW, value: '7', href: '/subscriptions', details: 'The rule.' }),
    );
    expect(count(markup, '<a ')).toBe(1);
    expect(markup).toContain('<a href="/subscriptions" class="admin-metric-main" data-linked="on">');
    expect(markup.indexOf('</a>')).toBeLessThan(markup.indexOf('<details'));
    expect(markup).toContain('The rule.');
  });

  test('note, extra content, icon and the featured size are optional', () => {
    const bare = html(createElement(MetricTile, { metric: PAID_NOW, value: '7' }));
    for (const absent of ['admin-metric-note', 'admin-metric-after', 'admin-icon-square', 'data-featured', '<details', '<a ']) {
      expect(bare).not.toContain(absent);
    }
    const full = html(
      createElement(MetricTile, {
        metric: PAID_NOW,
        value: '7',
        note: 'Trials are not counted.',
        after: createElement('span', null, 'meter'),
        icon: 'subscriptions',
        tone: 'info',
        featured: true,
        details: '',
      }),
    );
    expect(full).toContain('<div class="admin-metric" data-featured="on">');
    expect(full).toContain('<div class="admin-metric-main" data-icon="on">');
    expect(full).toContain('<span class="admin-icon-square" data-tone="info">');
    expect(full).toContain('<div class="admin-metric-after"><span>meter</span></div>');
    expect(full).toContain('<p class="admin-metric-note">Trials are not counted.</p>');
    // An empty counting rule leaves no "What counts here?" behind.
    expect(full).not.toContain('<details');
    // The meter comes AFTER the figure, never before it.
    expect(full.indexOf('admin-metric-value')).toBeLessThan(full.indexOf('admin-metric-after'));
  });

  test('StatCard keeps a caller-written caption for figures outside the manifest', () => {
    const markup = html(createElement(StatCard, { label: 'Open cases', value: '3', hint: 'Waiting for a reply.' }));
    expect(markup).toContain('<h2 class="admin-metric-caption text-sm text-midGray">Open cases</h2>');
    expect(markup).toContain('<p class="admin-metric-value font-sans">3</p>');
    expect(html(createElement(StatCard, { label: 'x', value: '৳ 1', hint: 'y', isMoney: true }))).toContain(
      'admin-metric-value font-mono',
    );
  });
});

// ──────────────────────────────────────────────────── what a page shows instead

describe('ErrorNotice', () => {
  const notice = (message: string, t?: Translate): string => html(createElement(ErrorNotice, { message, t }));

  test('is an alert carrying the sentence it was handed', () => {
    for (const sentence of FIXED_SENTENCES) {
      const markup = notice(sentence);
      expect(markup.startsWith('<div role="alert" class="admin-notice">')).toBe(true);
      expect(markup).toContain('<p class="admin-notice-text">' + sentence + '</p>');
    }
  });

  test('it never contains a reason other than its own', () => {
    for (const sentence of [...FIXED_SENTENCES, 'That report could not be built.']) {
      const markup = notice(sentence);
      for (const other of FIXED_SENTENCES) {
        if (other !== sentence) expect(markup).not.toContain(other);
      }
      expect(markup).not.toContain('title=');
    }
  });

  test('a signed-out reader is offered the sign-in page, as a full page load', () => {
    const markup = notice(SESSION_ENDED_SENTENCE);
    expect(markup).toContain('<p class="admin-notice-title">You are signed out</p>');
    expect(markup).toMatch(/<a href="\/login" class="admin-button">.*Sign in<\/a>/);
    expect(markup).not.toContain('Try again');
    expect(markup).not.toContain('Go to the dashboard');
  });

  test('a refused reader is offered the dashboard, not another try', () => {
    const markup = notice(FORBIDDEN_SENTENCE);
    expect(markup).toContain('<p class="admin-notice-title">This page is not open to you</p>');
    expect(markup).toContain('<a href="/" class="admin-button" data-variant="secondary">Go to the dashboard</a>');
    expect(markup).not.toContain('Try again');
    expect(markup).not.toContain('href="/login"');
  });

  test.each([
    [NOT_CONFIGURED_SENTENCE, 'Setup is not finished'],
    [DATA_FAILED_SENTENCE, 'This page did not load'],
    [UNEXPECTED_SENTENCE, 'Something went wrong'],
  ])('a failed load can be tried again: %s', (sentence, title) => {
    const markup = notice(sentence);
    expect(markup).toContain('<p class="admin-notice-title">' + title + '</p>');
    expect(markup).toMatch(/<a href="" class="admin-button" data-variant="secondary">.*Try again<\/a>/);
    expect(markup).not.toContain('href="/login"');
  });

  test("a page's own message stands alone, without a headline", () => {
    const markup = notice('That report could not be built.');
    expect(markup).not.toContain('admin-notice-title');
    expect(markup).toContain('<p class="admin-notice-text">That report could not be built.</p>');
    expect(markup).toContain('Try again');
  });

  test('there is exactly one next step, whatever the sentence', () => {
    for (const sentence of [...FIXED_SENTENCES, 'That report could not be built.']) {
      expect(count(notice(sentence), 'class="admin-button"')).toBe(1);
    }
  });

  test('in Bengali the fixed sentences are translated', () => {
    const markup = notice(FORBIDDEN_SENTENCE, BENGALI);
    expect(markup).toContain(BENGALI(FORBIDDEN_SENTENCE));
    expect(markup).toContain(BENGALI('This page is not open to you'));
    expect(markup).not.toContain(FORBIDDEN_SENTENCE);
    expect(markup).not.toContain('lang=');
  });

  test('a message with no Bengali entry stays English and is marked as English', () => {
    const markup = notice('That report could not be built.', BENGALI);
    expect(markup).toContain('<p class="admin-notice-text" lang="en">That report could not be built.</p>');
    // In English mode nothing is marked: the whole page already is English.
    expect(notice('That report could not be built.')).not.toContain('lang=');
  });
});

describe('PageSkeleton', () => {
  test('announces what is loading, once, politely', () => {
    const markup = html(createElement(PageSkeleton, { label: 'the dashboard' }));
    expect(count(markup, 'role="status"')).toBe(1);
    expect(markup).toContain('<p role="status" aria-live="polite" class="admin-hero-title">');
    expect(markup).toContain('<span class="admin-only-en" lang="en">Loading the dashboard…</span>');
    expect(markup).not.toContain('role="alert"');
  });

  test('carries the Bengali sentence too; the stylesheet shows one of the two', () => {
    const markup = html(createElement(PageSkeleton, { label: 'the dashboard' }));
    const bengali = BENGALI('Loading {label}…', { label: BENGALI('the dashboard') });
    expect(bengali).not.toContain('Loading');
    expect(bengali).not.toContain('{');
    expect(markup).toContain('<span class="admin-only-bn" lang="bn">' + bengali + '</span>');
  });

  test('has the shape of a loaded page, and its placeholder shapes are hidden from a screen reader', () => {
    const markup = html(createElement(PageSkeleton, { label: 'the dashboard' }));
    expect(markup.startsWith('<div class="admin-hero" data-lift="on">')).toBe(true);
    expect(markup).toContain('<div aria-hidden="true" class="admin-stack">');
    // Every shimmering bar is hidden itself, or sits inside the hidden stack.
    const stackStart = markup.indexOf('<div aria-hidden="true" class="admin-stack">');
    const heroBars = markup.slice(0, stackStart).match(/<div[^>]*admin-shimmer[^>]*>/g) ?? [];
    expect(heroBars.length).toBe(2);
    for (const bar of heroBars) expect(bar).toContain('aria-hidden="true"');
    expect(count(markup.slice(stackStart), 'admin-shimmer')).toBeGreaterThan(8);
  });

  test('an unknown label still renders: English words inside the Bengali sentence', () => {
    const markup = html(createElement(PageSkeleton, { label: 'the new page' }));
    expect(markup).toContain('Loading the new page…');
    expect(markup).toContain(BENGALI('Loading {label}…', { label: 'the new page' }));
  });
});

describe('AuditSourceNotice', () => {
  const UNAVAILABLE = 'This view shows only part of the history.';

  test('a complete history says so quietly, with the source one click away', () => {
    const markup = html(createElement(AuditSourceNotice, { unavailable: null }));
    expect(markup).toContain('Complete history');
    expect(markup).toContain('data-tone="good"');
    // The route contract test looks for both of these on a healthy page.
    expect(markup).toContain('durable');
    expect(markup).toContain('<code>admin_audit_log</code>');
    expect(markup).not.toMatch(/<details[^>]* open/);
    expect(markup).not.toContain('role="alert"');
    expect(markup).not.toContain('role="status"');
  });

  test('an incomplete history says so loudly, as a status, with the sentence it was given', () => {
    const markup = html(createElement(AuditSourceNotice, { unavailable: UNAVAILABLE }));
    expect(markup).toContain('role="status"');
    expect(markup).toContain('data-tone="attention"');
    expect(markup).toContain('Not the full history.');
    expect(markup).toContain(UNAVAILABLE);
    expect(markup).not.toContain('Complete history');
    expect(markup).not.toContain('role="alert"');
    expect(markup).not.toContain('lang=');
  });

  test('in Bengali an untranslated sentence is marked as English', () => {
    const markup = html(createElement(AuditSourceNotice, { unavailable: UNAVAILABLE, t: BENGALI }));
    expect(markup).toContain('<span lang="en">' + UNAVAILABLE + '</span>');
    expect(markup).toContain(BENGALI('Not the full history.'));
  });
});

// ──────────────────────────────────────────────────────────────── the shell

describe('AdminNavigation', () => {
  // A small menu of the same shape as the real one (NAV_LINKS in
  // app/layout.tsx). Since 2026-12-15 Owners (/accounts) is an entry of its
  // own, so an owner's page highlights Owners and no longer Subscriptions.
  // Two entries still have a second address they are current for: a
  // pharmacy's own page (/shops/…) and the payment list (/payments).
  const GROUPS: readonly NavigationGroup[] = [
    { id: 'home', title: null, links: [{ href: '/', label: 'Dashboard', icon: 'dashboard', alsoCurrentFor: [] }] },
    {
      id: 'business',
      title: 'Business',
      links: [
        { href: '/accounts', label: 'Owners', icon: 'users', alsoCurrentFor: [] },
        { href: '/pharmacies', label: 'Pharmacies', icon: 'pharmacies', alsoCurrentFor: ['/shops'] },
        { href: '/subscriptions', label: 'Subscriptions', icon: 'subscriptions', alsoCurrentFor: [] },
        { href: '/revenue', label: 'Revenue', icon: 'income', alsoCurrentFor: ['/payments'] },
      ],
    },
  ];

  const navigationAt = (pathname: string): string => {
    browser.pathname = pathname;
    return html(createElement(AdminNavigation, { label: 'Main navigation', groups: GROUPS }));
  };

  const currentAt = (pathname: string): string[] =>
    [...navigationAt(pathname).matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g)].map((match) => match[1] ?? '');

  test('is one labelled nav holding exactly the links it was given', () => {
    const markup = navigationAt('/');
    expect(markup.startsWith('<nav aria-label="Main navigation" class="admin-navigation">')).toBe(true);
    expect(count(markup, '<nav')).toBe(1);
    expect([...markup.matchAll(/href="([^"]+)"/g)].map((match) => match[1])).toEqual([
      '/',
      '/accounts',
      '/pharmacies',
      '/subscriptions',
      '/revenue',
    ]);
  });

  test('every link has an icon and its word; the first group has no caption', () => {
    const markup = navigationAt('/');
    expect(count(markup, '<svg')).toBe(5);
    expect(count(markup, 'admin-nav-caption')).toBe(1);
    expect(markup).toContain('<p class="admin-eyebrow admin-nav-caption">Business</p>');
  });

  test.each([
    ['/', ['/']],
    ['/pharmacies', ['/pharmacies']],
    ['/pharmacies/anything/below', ['/pharmacies']],
    // Below a second address: the entry that names it, and only that one.
    ['/shops/shop-1', ['/pharmacies']],
    ['/payments', ['/revenue']],
    ['/revenue', ['/revenue']],
    // An owner's page is under Owners' own address, so Owners alone.
    ['/accounts', ['/accounts']],
    ['/accounts/acc-1', ['/accounts']],
    ['/subscriptions', ['/subscriptions']],
  ])('on %s the current entry is %j', (pathname, expected) => {
    expect(currentAt(pathname)).toEqual(expected);
  });

  test('a look-alike address highlights nothing', () => {
    expect(currentAt('/pharmaciesx')).toEqual([]);
    expect(currentAt('/shopsy/1')).toEqual([]);
    expect(currentAt('/accountsx')).toEqual([]);
    expect(currentAt('/settings')).toEqual([]);
  });

  test('the dashboard is current only on the dashboard', () => {
    expect(currentAt('/pharmacies')).not.toContain('/');
    expect(currentAt('/anything')).toEqual([]);
  });
});

describe('the language and appearance controls', () => {
  test('each language is named in itself, whatever the page language', () => {
    for (const initial of ['en', 'bn'] as const) {
      const markup = html(createElement(LanguageControl, { initial, label: 'Language' }));
      expect(markup).toContain('role="group" aria-label="Language"');
      expect(markup).toContain('<button type="button" lang="en" aria-pressed="' + String(initial === 'en') + '">English</button>');
      expect(markup).toContain('<button type="button" lang="bn" aria-pressed="' + String(initial === 'bn') + '">বাংলা</button>');
    }
  });

  test('the appearance control marks the saved mode and names every button', () => {
    const markup = html(createElement(AppearanceControls, { initial: 'night' }));
    expect(markup).toContain('role="group" aria-label="Appearance"');
    expect(count(markup, '<button')).toBe(3);
    expect(count(markup, 'aria-pressed="true"')).toBe(1);
    expect(markup).toMatch(/data-appearance-choice="night" aria-pressed="true"/);
    for (const word of ['System', 'Day', 'Night']) {
      expect(markup).toContain('<span class="admin-segment-label">' + word + '</span>');
    }
    expect(count(markup, '<svg')).toBe(3);
  });

  test('it is given its words, already translated', () => {
    const markup = html(
      createElement(AppearanceControls, {
        initial: 'system',
        labels: {
          group: BENGALI('Appearance'),
          modes: { system: BENGALI('System'), day: BENGALI('Day'), night: BENGALI('Night') },
          titles: {
            system: BENGALI('Follow your device appearance'),
            day: BENGALI('Use day mode'),
            night: BENGALI('Use night mode'),
          },
        },
      }),
    );
    expect(markup).toContain('aria-label="' + BENGALI('Appearance') + '"');
    expect(markup).toContain('title="' + BENGALI('Use night mode') + '"');
    expect(markup).not.toMatch(/>(System|Day|Night)</);
    expect(markup).toMatch(/data-appearance-choice="system" aria-pressed="true"/);
  });
});
