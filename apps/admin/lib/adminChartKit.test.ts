// 2026-12-08 redesign — the chart kit, rendered (components/charts/).
//
// What these tests protect:
//   - the NUMBERS ARE ALWAYS IN THE HTML: the table twin sits inside a closed
//     <details>, present whether or not anybody opens it;
//   - a HIDDEN value is a dash and the fixed words, never a zero and never a
//     drawn part;
//   - a panel's DOM id comes from its ENGLISH heading, so a translated page
//     keeps the same ids;
//   - money keeps the money font and every other number the text font
//     (CLAUDE.md rule 6), by class, never by a font name;
//   - a page cannot replace the fixed sentence that explains withheld money.

import { createElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import ChartPanel from '../components/charts/ChartPanel';
import Meter from '../components/charts/Meter';
import RankedBars from '../components/charts/RankedBars';
import SegmentedBar from '../components/charts/SegmentedBar';
import Sparkline from '../components/charts/Sparkline';
import { createTranslator } from '../i18n/translate';

vi.mock('next/link', async () => {
  const react = await import('react');
  return {
    default: ({ href, className, children }: { href: string; className?: string; children?: ReactNode }) =>
      react.createElement('a', { href, className }, children),
  };
});

// The loader owns `next/dynamic` and Recharts. What matters here is what the
// server component HANDS it, so the stub prints its props.
vi.mock('../components/charts/ChartLoader', async () => {
  const react = await import('react');
  return {
    default: (props: {
      kind: string;
      valueLabel: string;
      points: ReadonlyArray<{ value: number | null; display?: string }>;
      isMoney?: boolean;
      wholeNumbers?: boolean;
      hiddenLabel?: string;
    }) =>
      react.createElement('div', {
        'data-chart': props.valueLabel,
        'data-kind': props.kind,
        'data-money': String(props.isMoney),
        'data-whole': String(props.wholeNumbers),
        'data-hidden-label': props.hiddenLabel,
        'data-values': props.points.map((point) => (point.value === null ? 'null' : String(point.value))).join(','),
        'data-display': props.points.map((point) => point.display ?? '').join('|'),
      }),
  };
});

const BENGALI = createTranslator('bn');
const html = (element: ReactElement): string => renderToStaticMarkup(element);
const count = (text: string, part: string): number => text.split(part).length - 1;
/** The table twin of a panel: everything inside its <details>. */
const twin = (markup: string): string => /<details[\s\S]*<\/details>/.exec(markup)?.[0] ?? '';

const TREND = [
  { label: '1 Dec', value: 3 },
  { label: '2 Dec', value: null },
  { label: '3 Dec', value: 12 },
];

const panel = (props: Record<string, unknown>): ReactElement =>
  createElement(ChartPanel, {
    heading: 'Registrations, last 30 days',
    description: 'New pharmacies each day.',
    kind: 'trend',
    points: TREND,
    valueLabel: 'New pharmacies',
    emptyMessage: 'Nothing yet.',
    ...props,
  } as Parameters<typeof ChartPanel>[0]);

// ──────────────────────────────────────────────────────────────── Sparkline

describe('Sparkline', () => {
  test('is decoration unless it is given words', () => {
    const plain = html(createElement(Sparkline, { values: [1, 4, 2] }));
    const named = html(createElement(Sparkline, { values: [1, 4, 2], label: 'New pharmacies, 30 days' }));

    expect(plain).toContain('aria-hidden="true"');
    expect(plain).not.toContain('role="img"');
    expect(named).toContain('role="img"');
    expect(named).toContain('aria-label="New pharmacies, 30 days"');
    expect(named).not.toContain('aria-hidden');
  });

  test('draws one line, its wash and an end marker', () => {
    const markup = html(createElement(Sparkline, { values: [1, 4, 2] }));

    expect(count(markup, 'class="admin-spark-line admin-draw"')).toBe(1);
    expect(count(markup, 'class="admin-spark-area admin-fade"')).toBe(1);
    expect(count(markup, '<circle')).toBe(1);
    expect(markup).toContain('pathLength="1"');
  });

  test('a hidden value splits the line in two; nothing joins the sides', () => {
    const markup = html(createElement(Sparkline, { values: [1, 2, null, 3, 4] }));

    expect(count(markup, 'admin-spark-line')).toBe(2);
  });

  test('a single value is one marker and no line', () => {
    const markup = html(createElement(Sparkline, { values: [null, 5, null] }));

    expect(markup).not.toContain('admin-spark-line');
    expect(count(markup, '<circle')).toBe(1);
  });

  test('nothing visible renders nothing at all', () => {
    expect(html(createElement(Sparkline, { values: [] }))).toBe('');
    expect(html(createElement(Sparkline, { values: [null, null] }))).toBe('');
  });

  test('never prints a broken coordinate', () => {
    for (const values of [[0, 0, 0], [7], [0], [3, null, 3]]) {
      expect(html(createElement(Sparkline, { values }))).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});

// ───────────────────────────────────────────────────────────── SegmentedBar

describe('SegmentedBar', () => {
  const PARTS = [
    { label: 'Active', value: 6, series: 1 },
    { label: 'Trial', value: 3, series: 2 },
    { label: 'Expired', value: 1, series: 6 },
  ];

  test('its accessible name lists every part with its value', () => {
    const markup = html(createElement(SegmentedBar, { label: 'Subscriptions by status', parts: PARTS }));

    expect(markup).toContain('role="img"');
    expect(markup).toContain('aria-label="Subscriptions by status: Active 6, Trial 3, Expired 1"');
  });

  test('draws one segment per part, sized by its value, in its series colour', () => {
    const markup = html(createElement(SegmentedBar, { label: 'Subscriptions', parts: PARTS }));

    expect(count(markup, 'class="admin-share-seg"')).toBe(3);
    expect(markup).toContain('data-series="1" style="flex-grow:6"');
    expect(markup).toContain('data-series="2" style="flex-grow:3"');
    expect(markup).toContain('data-series="6" style="flex-grow:1"');
  });

  test('the legend prints each name, value and share, and is hidden from a screen reader', () => {
    const markup = html(createElement(SegmentedBar, { label: 'Subscriptions', parts: PARTS }));

    expect(markup).toContain('<ul class="admin-share-legend" aria-hidden="true">');
    expect(count(markup, 'class="admin-share-item"')).toBe(3);
    expect(markup).toContain('<span class="admin-share-name">Active</span>');
    expect(markup).toContain('<span class="admin-share-pct tabular-nums">60%</span>');
    expect(markup).toContain('<span class="admin-share-pct tabular-nums">10%</span>');
  });

  test('a part of zero is in the legend and in the name, but is not drawn', () => {
    const markup = html(
      createElement(SegmentedBar, {
        label: 'Subscriptions',
        parts: [{ label: 'Active', value: 4 }, { label: 'Canceled', value: 0 }],
      }),
    );

    expect(count(markup, 'class="admin-share-seg"')).toBe(1);
    expect(count(markup, 'class="admin-share-item"')).toBe(2);
    expect(markup).toContain('Active 4, Canceled 0');
    expect(markup).toContain('<span class="admin-share-pct tabular-nums">0%</span>');
  });

  test('a zero total draws an empty track and states no share', () => {
    const markup = html(
      createElement(SegmentedBar, {
        label: 'Subscriptions',
        parts: [{ label: 'Active', value: 0 }, { label: 'Trial', value: 0 }],
      }),
    );

    expect(markup).toContain('<div class="admin-share-track" data-empty="on"></div>');
    expect(markup).not.toContain('admin-share-seg');
    expect(markup).not.toContain('admin-share-pct');
    expect(markup).not.toMatch(/NaN|Infinity/);
  });

  test('a hidden part: no bar, no share, the dash with a lock, and the fixed words in the name', () => {
    const markup = html(
      createElement(SegmentedBar, {
        label: 'Sales by district',
        parts: [{ label: 'Dhaka', value: 6 }, { label: 'Sylhet', value: null }],
      }),
    );

    expect(markup).toContain('data-empty="on"');
    expect(markup).not.toContain('admin-share-seg');
    // "100%" beside Dhaka would say the hidden district sold nothing.
    expect(markup).not.toContain('admin-share-pct');
    expect(markup).toContain('aria-label="Sales by district: Dhaka 6, Sylhet Hidden for privacy"');
    expect(markup).toMatch(/<svg[^>]*admin-icon[^>]*>[\s\S]*?<\/svg>—<\/span>/);
    expect(markup).not.toContain('Sylhet 0');
  });

  test('the words for a hidden part can be given in the page language', () => {
    const hiddenLabel = BENGALI('Hidden for privacy');
    const markup = html(
      createElement(SegmentedBar, {
        label: 'অবস্থা',
        parts: [{ label: 'সক্রিয়', value: null }],
        hiddenLabel,
      }),
    );

    expect(markup).toContain('সক্রিয় ' + hiddenLabel);
    expect(markup).not.toContain('Hidden for privacy');
  });

  test('money uses the money font and its formatted text; counts use the text font', () => {
    const money = html(
      createElement(SegmentedBar, {
        label: 'Income by plan',
        isMoney: true,
        parts: [{ label: 'Pro', value: 150000, display: '৳1,500.00' }],
      }),
    );
    const counts = html(createElement(SegmentedBar, { label: 'Subscriptions', parts: PARTS }));

    expect(money).toContain('class="admin-share-value tabular-nums font-mono">৳1,500.00</span>');
    expect(money).toContain('Income by plan: Pro ৳1,500.00');
    expect(counts).toContain('class="admin-share-value tabular-nums font-sans">6</span>');
    expect(counts).not.toContain('font-mono');
  });

  test('a series number the stylesheet has no colour for falls back to the neutral one', () => {
    const markup = html(
      createElement(SegmentedBar, {
        label: 'Statuses',
        parts: [{ label: 'Known', value: 1, series: 3 }, { label: 'Other', value: 1, series: 0 }, { label: 'Far', value: 1, series: 9 }],
      }),
    );

    expect(count(markup, 'data-series="3"')).toBe(2);
    expect(count(markup, 'data-series="0"')).toBe(4);
    expect(markup).not.toContain('data-series="9"');
  });

  test('a very long name is printed whole and breaks nothing', () => {
    const long = 'A status with a very long name indeed '.repeat(8).trim();
    const markup = html(
      createElement(SegmentedBar, { label: 'Statuses', parts: [{ label: long, value: 2 }, { label: 'B', value: 2 }] }),
    );

    expect(markup).toContain('<span class="admin-share-name">' + long + '</span>');
    expect(count(markup, 'class="admin-share-seg"')).toBe(2);
  });

  test('the share can be left out', () => {
    const markup = html(createElement(SegmentedBar, { label: 'Subscriptions', parts: PARTS, showShare: false }));

    expect(markup).not.toContain('admin-share-pct');
  });
});

// ──────────────────────────────────────────────────────────────────── Meter

describe('Meter', () => {
  test('is a meter with a name and a value from 0 to 100', () => {
    const markup = html(createElement(Meter, { value: 3, max: 12, label: '3 of 12 days used' }));

    expect(markup).toContain('role="meter"');
    expect(markup).toContain('aria-label="3 of 12 days used"');
    expect(markup).toContain('aria-valuemin="0"');
    expect(markup).toContain('aria-valuemax="100"');
    expect(markup).toContain('aria-valuenow="25"');
    expect(markup).toContain('style="width:25%"');
  });

  test('never overflows its track and never goes below empty', () => {
    expect(html(createElement(Meter, { value: 40, max: 10, label: 'Over' }))).toContain('style="width:100%"');
    expect(html(createElement(Meter, { value: -2, max: 10, label: 'Under' }))).toContain('style="width:0%"');
  });

  test('a zero maximum and a hidden value are an empty meter, not a broken one', () => {
    for (const props of [
      { value: 5, max: 0, label: 'No maximum' },
      { value: null, max: 10, label: 'Hidden' },
      { value: 5, max: null, label: 'Unknown maximum' },
    ]) {
      const markup = html(createElement(Meter, props));
      expect(markup).toContain('aria-valuenow="0"');
      expect(markup).toContain('style="width:0%"');
      expect(markup).not.toMatch(/NaN|Infinity/);
    }
  });

  test('the tone is a data attribute the stylesheet reads', () => {
    expect(html(createElement(Meter, { value: 1, max: 2, label: 'Half', tone: 'attention' }))).toContain(
      'data-tone="attention"',
    );
    expect(html(createElement(Meter, { value: 1, max: 2, label: 'Half' }))).not.toContain('data-tone');
  });
});

// ─────────────────────────────────────────────────────────────── RankedBars

describe('RankedBars', () => {
  const ITEMS = [
    { label: 'Dhaka', value: 4 },
    { label: 'Chattogram', value: 8, href: '/pharmacies?district=chattogram' },
    { label: 'Sylhet', value: null },
  ];

  test('is a named ordered list, largest first, hidden last', () => {
    const markup = html(createElement(RankedBars, { label: 'Pharmacies by district', items: ITEMS }));

    expect(markup).toContain('<ol class="admin-ranked" aria-label="Pharmacies by district">');
    expect(markup.indexOf('Chattogram')).toBeLessThan(markup.indexOf('Dhaka'));
    expect(markup.indexOf('Dhaka')).toBeLessThan(markup.indexOf('Sylhet'));
  });

  test('each bar is measured against the largest value', () => {
    const markup = html(createElement(RankedBars, { label: 'Pharmacies by district', items: ITEMS }));

    expect(markup).toContain('style="width:100%"');
    expect(markup).toContain('style="width:50%"');
    expect(count(markup, 'admin-ranked-fill')).toBe(2);
  });

  test('a hidden value shows the dash and a labelled lock, and has no bar', () => {
    const markup = html(createElement(RankedBars, { label: 'By district', items: [{ label: 'Sylhet', value: null }] }));

    expect(markup).toContain('aria-label="Hidden for privacy"');
    expect(markup).toContain('—</span>');
    expect(markup).not.toContain('admin-ranked-fill');
    expect(markup).not.toContain('>0<');
  });

  test('a name with a link is a link; the others are plain text', () => {
    const markup = html(createElement(RankedBars, { label: 'By district', items: ITEMS }));

    expect(markup).toContain('<a href="/pharmacies?district=chattogram" class="admin-ranked-label">Chattogram</a>');
    expect(markup).toContain('<span class="admin-ranked-label">Dhaka</span>');
  });

  test('the limit keeps the top rows', () => {
    const markup = html(createElement(RankedBars, { label: 'By district', items: ITEMS, limit: 1 }));

    expect(count(markup, 'class="admin-ranked-row"')).toBe(1);
    expect(markup).toContain('Chattogram');
    expect(markup).not.toContain('Dhaka');
  });

  test('money uses the money font and its formatted text', () => {
    const markup = html(
      createElement(RankedBars, {
        label: 'Income by plan',
        isMoney: true,
        items: [{ label: 'Pro', value: 150000, display: '৳1,500.00' }],
      }),
    );

    expect(markup).toContain('class="admin-ranked-value tabular-nums font-mono">৳1,500.00</span>');
  });

  test('all zeros, an empty list and a very long name all render cleanly', () => {
    const long = 'Pharmacy '.repeat(40).trim();
    const zeros = html(createElement(RankedBars, { label: 'Zeros', items: [{ label: long, value: 0 }] }));
    const empty = html(createElement(RankedBars, { label: 'Nothing', items: [] }));

    expect(zeros).toContain(long);
    expect(zeros).toContain('style="width:0%"');
    expect(zeros).not.toMatch(/NaN|Infinity/);
    expect(empty).toBe('<ol class="admin-ranked" aria-label="Nothing"></ol>');
  });
});

// ─────────────────────────────────────────────────────────────── ChartPanel

describe('ChartPanel', () => {
  test('is one labelled region whose id comes from the English heading', () => {
    const markup = html(panel({}));

    expect(markup).toContain('aria-labelledby="chart-registrations-last-30-days"');
    expect(markup).toContain('<h2 id="chart-registrations-last-30-days" class="admin-card-title">Registrations, last 30 days</h2>');
    expect(markup).toContain('New pharmacies each day.');
  });

  test('a translated heading is shown, and the id does not change', () => {
    const shown = 'নতুন ফার্মেসি, গত 30 দিন';
    const markup = html(panel({ displayHeading: shown, t: BENGALI }));

    expect(markup).toContain('aria-labelledby="chart-registrations-last-30-days"');
    expect(markup).toContain('<h2 id="chart-registrations-last-30-days" class="admin-card-title">' + shown + '</h2>');
    expect(markup).not.toContain('Registrations, last 30 days');
    // The table is named in the page language too.
    expect(markup).toContain('aria-label="' + shown + '"');
  });

  test('the numbers are in the HTML, inside a CLOSED disclosure', () => {
    const markup = html(panel({}));
    const table = twin(markup);

    expect(count(markup, '<details')).toBe(1);
    expect(markup).not.toMatch(/<details[^>]* open/);
    expect(markup).toContain('Show numbers');
    expect(table).toContain('<table>');
    expect(count(table, '<tr>')).toBe(4);
    for (const point of TREND) expect(table).toContain(point.label);
    expect(table).toContain('>3</td>');
    expect(table).toContain('>12</td>');
    // Reachable by keyboard when it scrolls, and named.
    expect(table).toContain('role="region"');
    expect(table).toContain('tabindex="0"');
  });

  test('a hidden value is a dash with its reason, in the table and never a zero', () => {
    const table = twin(html(panel({})));

    expect(table).toContain('<span title="Withheld: fewer than five pharmacies contributed.">—</span>');
    expect(table).not.toMatch(/>\s*0\s*</);
  });

  test('the drawn chart is hidden from a screen reader; the table is not', () => {
    const markup = html(panel({}));

    expect(markup).toContain('<div class="admin-chart-figure" aria-hidden="true">');
    expect(twin(markup)).not.toContain('aria-hidden="true"><table');
    expect(markup.indexOf('admin-chart-figure')).toBeLessThan(markup.indexOf('<details'));
  });

  test('the chart is handed every point, hidden ones as gaps, with the value already formatted', () => {
    const markup = html(panel({}));

    expect(markup).toContain('data-chart="New pharmacies"');
    expect(markup).toContain('data-kind="trend"');
    expect(markup).toContain('data-values="3,null,12"');
    expect(markup).toContain('data-display="3||12"');
    expect(markup).toContain('data-hidden-label="Hidden for privacy"');
  });

  test('a count gets whole-number axis steps; money and a custom format do not', () => {
    const format = (value: number): string => String(value) + '%';

    expect(html(panel({}))).toContain('data-whole="true"');
    expect(html(panel({ isMoney: true }))).toContain('data-whole="false"');
    expect(html(panel({ format }))).toContain('data-whole="false"');
    expect(html(panel({ format, wholeNumbers: true }))).toContain('data-whole="true"');
    expect(html(panel({ wholeNumbers: false }))).toContain('data-whole="false"');
  });

  test('a custom format is used in the table and handed to the chart', () => {
    const markup = html(panel({ format: (value: number) => 'Tk ' + String(value) }));

    expect(twin(markup)).toContain('>Tk 12</td>');
    expect(markup).toContain('data-display="Tk 3||Tk 12"');
  });

  test('money cells use the money font; count cells use the text font (rule 6)', () => {
    const money = twin(html(panel({ isMoney: true })));
    const counts = twin(html(panel({})));

    expect(count(money, 'class="admin-num font-mono tabular-nums"')).toBe(3);
    expect(money).not.toContain('font-sans');
    expect(count(counts, 'class="admin-num font-sans tabular-nums"')).toBe(3);
    expect(counts).not.toContain('font-mono');
  });

  test('the takeaway is one sentence above the chart, and absent when not given', () => {
    const withTakeaway = html(panel({ takeaway: '15 new pharmacies in the last 30 days.' }));

    expect(withTakeaway).toContain('<p class="admin-chart-takeaway">15 new pharmacies in the last 30 days.</p>');
    expect(withTakeaway.indexOf('admin-chart-takeaway')).toBeLessThan(withTakeaway.indexOf('admin-chart-figure'));
    expect(html(panel({}))).not.toContain('admin-chart-takeaway');
    expect(html(panel({ takeaway: '' }))).not.toContain('admin-chart-takeaway');
  });

  test('no points at all: the empty sentence as a status, no chart and no table', () => {
    const markup = html(panel({ points: [] }));

    expect(markup).toContain('<p role="status" class="admin-chart-empty">Nothing yet.</p>');
    expect(markup).not.toContain('data-chart');
    expect(markup).not.toContain('<details');
    expect(markup).not.toContain('<table');
  });

  test('every value hidden: nothing is drawn, the table still lists each period as hidden', () => {
    const markup = html(panel({ points: [{ label: '1 Dec', value: null }, { label: '2 Dec', value: null }] }));

    expect(markup).not.toContain('data-chart');
    expect(markup).toContain('Nothing to draw yet: every value in this period is hidden.');
    expect(count(twin(markup), '—')).toBe(2);
  });

  test('withheld periods are stated in a sentence; none means no sentence', () => {
    expect(html(panel({ withheld: 1 }))).toContain(
      '1 bucket was withheld. Fewer than five pharmacies contributed to it.',
    );
    expect(html(panel({ withheld: 3 }))).toContain(
      '3 buckets were withheld. Fewer than five pharmacies contributed to them.',
    );
    expect(html(panel({}))).not.toContain('admin-chart-note');
    expect(html(panel({ withheld: 0 }))).not.toContain('withheld.');
  });

  test('a count chart may be given a plain sentence for its hidden periods', () => {
    const markup = html(panel({ withheld: 2, withheldNote: '2 days are hidden.' }));

    expect(markup).toContain('<p class="admin-chart-note">2 days are hidden.</p>');
    expect(markup).not.toContain('buckets were withheld');
  });

  test('a MONEY chart keeps its fixed reason: a page cannot replace it', () => {
    const plain = html(panel({ isMoney: true, withheld: 2 }));
    const overridden = html(panel({ isMoney: true, withheld: 2, withheldNote: 'Nothing to see here.' }));

    expect(overridden).not.toContain('Nothing to see here.');
    expect(overridden).toContain('2 buckets were withheld.');
    // Word for word what the panel says without the override.
    expect(overridden).toBe(plain);
  });

  test('in Bengali the built-in English fine print is marked as English', () => {
    const bengali = html(panel({ withheld: 1, t: BENGALI }));
    const english = html(panel({ withheld: 1 }));

    expect(bengali).toContain('<p class="admin-chart-note" lang="en">');
    expect(english).toContain('<p class="admin-chart-note">');
    expect(bengali).toContain(BENGALI('Show numbers'));
    expect(bengali).toContain('<th scope="col">' + BENGALI('Period') + '</th>');
    expect(bengali).toContain('data-hidden-label="' + BENGALI('Hidden for privacy') + '"');
  });

  test('the column headings can be named by the page', () => {
    const table = twin(html(panel({ periodLabel: 'Date' })));

    expect(table).toContain('<th scope="col">Date</th>');
    expect(table).toContain('<th scope="col" class="admin-num">New pharmacies</th>');
    expect(twin(html(panel({})))).toContain('<th scope="col">Period</th>');
  });

  test('kind "share" is drawn on the server as a segmented bar, with the same table twin', () => {
    const markup = html(
      panel({
        heading: 'Subscriptions by status',
        kind: 'share',
        valueLabel: 'Subscriptions',
        points: [
          { label: 'Active', value: 6, series: 1 },
          { label: 'Trial', value: 2, series: 2 },
        ],
      }),
    );

    expect(markup).not.toContain('data-chart');
    expect(markup).toContain('aria-label="Subscriptions by status: Active 6, Trial 2"');
    expect(count(markup, 'class="admin-share-seg"')).toBe(2);
    expect(markup).toContain('aria-labelledby="chart-subscriptions-by-status"');
    expect(twin(markup)).toContain('>6</td>');
    expect(twin(markup)).toContain('>2</td>');
  });

  test('kind "ranked" is drawn on the server as ranked bars, with the same table twin', () => {
    const markup = html(
      panel({
        heading: 'Pharmacies by district',
        kind: 'ranked',
        valueLabel: 'Pharmacies',
        points: [{ label: 'Dhaka', value: 2 }, { label: 'Sylhet', value: 9 }],
      }),
    );

    expect(markup).not.toContain('data-chart');
    expect(markup).toContain('<ol class="admin-ranked" aria-label="Pharmacies by district">');
    // Ranked in the figure, in the page's own order in the table.
    const table = twin(markup);
    const figure = markup.slice(0, markup.indexOf('<details'));
    expect(figure.indexOf('Sylhet')).toBeLessThan(figure.indexOf('Dhaka'));
    expect(table.indexOf('Dhaka')).toBeLessThan(table.indexOf('Sylhet'));
  });

  test('an icon is drawn before the heading only when asked for', () => {
    expect(html(panel({ icon: 'store' }))).toContain('admin-icon-square');
    expect(html(panel({}))).not.toContain('admin-icon-square');
  });
});
