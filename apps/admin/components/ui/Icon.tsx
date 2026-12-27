// The admin icon set: one component, inline SVG, no icon library.
//
// Every glyph is drawn on a 24px grid with a 1.75 stroke and round caps, so
// any two icons look like siblings at 16, 20 or 24px. The colour is
// `currentColor`: an icon takes the colour of the text beside it.
//
// `aria-hidden` by default, because an icon here always sits next to the word
// it illustrates. Pass `title` only for the rare icon that stands alone; it
// then becomes a labelled image.
//
// No server-only import and no hooks: the two small client components of the
// shell (navigation, appearance) can render it too.

const ICON_PATHS = {
  // ── the twelve destinations (Owners uses `users`, under people) ──
  dashboard: [
    'M4 3h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z',
    'M15 3h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z',
    'M15 12h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z',
    'M4 16h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z',
  ],
  pharmacies: [
    'M3 9.5 4.6 4h14.8L21 9.5',
    'M3 9.5a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0',
    'M5 12.5V20h14v-7.5',
    'M12 13.5v4',
    'M10 15.5h4',
  ],
  subscriptions: [
    'M17 2.5l4 4-4 4',
    'M3 11.5v-1a4 4 0 0 1 4-4h14',
    'M7 21.5l-4-4 4-4',
    'M21 12.5v1a4 4 0 0 1-4 4H3',
  ],
  income: [
    'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
    'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
    'M6 12h.01',
    'M18 12h.01',
  ],
  analytics: ['M3 3v16a2 2 0 0 0 2 2h16', 'M7 15l4-5 3.5 3L20 7'],
  maps: ['M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z', 'M9 3v15', 'M15 6v15'],
  reports: [
    'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z',
    'M14 3v5h5',
    'M9 13h6',
    'M9 17h6',
  ],
  support: [
    'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    'M5.6 5.6l3.6 3.6',
    'M14.8 14.8l3.6 3.6',
    'M18.4 5.6l-3.6 3.6',
    'M9.2 14.8l-3.6 3.6',
  ],
  admins: [
    'M12 3 4.5 6v5.5c0 4.6 3.1 8.1 7.5 9.5 4.4-1.4 7.5-4.9 7.5-9.5V6z',
    'M9 12l2.2 2.2L15 10.4',
  ],
  audit: [
    'M9 4h6a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z',
    'M8 5.5H7a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7.5a2 2 0 0 0-2-2h-1',
    'M9 12h6',
    'M9 16h4',
  ],
  settings: [
    'M4 6h9',
    'M17 6h3',
    'M15 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    'M4 12h3',
    'M11 12h9',
    'M9 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    'M4 18h9',
    'M17 18h3',
    'M15 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  ],

  // ── status and feedback ──
  lock: [
    'M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z',
    'M8 11V7.5a4 4 0 0 1 8 0V11',
  ],
  info: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 11v5', 'M12 7.75h.01'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  alert: [
    'M10.3 4.6 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0z',
    'M12 9.5V14',
    'M12 17.25h.01',
  ],
  x: ['M6 6l12 12', 'M18 6 6 18'],
  minus: ['M6 12h12'],
  plus: ['M12 5v14', 'M5 12h14'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  sparkle: [
    'M12 3c.6 4.6 4.4 8.4 9 9-4.6.6-8.4 4.4-9 9-.6-4.6-4.4-8.4-9-9 4.6-.6 8.4-4.4 9-9z',
  ],
  bell: ['M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z', 'M10 20a2.2 2.2 0 0 0 4 0'],

  // ── finding and moving ──
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 20l-4-4'],
  filter: ['M21 4H3l7 8.3V18l4 2v-7.7z'],
  'chevron-down': ['M6 9l6 6 6-6'],
  'chevron-up': ['M6 15l6-6 6 6'],
  'chevron-left': ['M15 6l-6 6 6 6'],
  'chevron-right': ['M9 6l6 6-6 6'],
  'arrow-up': ['M12 19V5', 'M6 11l6-6 6 6'],
  'arrow-down': ['M12 5v14', 'M6 13l6 6 6-6'],
  'arrow-right': ['M5 12h14', 'M13 6l6 6-6 6'],
  'trend-up': ['M3 17l6-6 4 4 8-8', 'M15 7h6v6'],
  'trend-down': ['M3 7l6 6 4-4 8 8', 'M15 17h6v-6'],
  external: [
    'M14 4h6v6',
    'M20 4l-9 9',
    'M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4',
  ],
  refresh: ['M4.5 9.3a8 8 0 0 1 15 0', 'M20 4.5v5h-5', 'M19.5 14.7a8 8 0 0 1-15 0', 'M4 19.5v-5h5'],
  download: ['M12 4v11', 'M7 10.5l5 5 5-5', 'M5 20h14'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  'sign-out': ['M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4', 'M15 8l4 4-4 4', 'M19 12H9'],

  // ── people and access ──
  user: ['M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M4.5 20a7.5 7.5 0 0 1 15 0'],
  users: [
    'M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    'M2.5 20a6.5 6.5 0 0 1 13 0',
    'M16 5.2a3.5 3.5 0 0 1 0 6.6',
    'M18 14.3a6.5 6.5 0 0 1 3.5 5.7',
  ],
  shield: ['M12 3 4.5 6v5.5c0 4.6 3.1 8.1 7.5 9.5 4.4-1.4 7.5-4.9 7.5-9.5V6z'],
  key: ['M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M11 12.2 20 3.5', 'M16.5 7l2.5 2.5', 'M14 9.5l2 2'],
  eye: [
    'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z',
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  ],
  'eye-off': [
    'M4 4l16 16',
    'M6.7 6.9C4 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.3-1',
    'M10 5.7c.6-.1 1.3-.2 2-.2 6 0 9.5 6.5 9.5 6.5s-.8 1.5-2.3 3',
    'M9.9 9.9a3 3 0 0 0 4.2 4.2',
  ],

  // ── things ──
  phone: ['M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M11 18h2'],
  calendar: [
    'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
    'M3 10h18',
    'M8 3v4',
    'M16 3v4',
  ],
  store: [
    'M3 9.5 4.6 4h14.8L21 9.5',
    'M3 9.5a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0',
    'M5 12.5V20h14v-7.5',
    'M10 20v-4.5h4V20',
  ],
  receipt: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9 12h6'],
  wallet: [
    'M4 6.5A2.5 2.5 0 0 1 6.5 4H18v4',
    'M4 6.5V18a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 6.5z',
    'M16.5 14h.01',
  ],
  coins: ['M9 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', 'M17.6 8.6a6 6 0 1 1-6.9 9.6', 'M9 8v4'],
  chart: ['M3 3v16a2 2 0 0 0 2 2h16', 'M8 17v-5', 'M13 17V8', 'M18 17v-7'],
  'map-pin': [
    'M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z',
    'M12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  ],
  'life-buoy': [
    'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    'M5.6 5.6l3.6 3.6',
    'M14.8 14.8l3.6 3.6',
    'M18.4 5.6l-3.6 3.6',
    'M9.2 14.8l-3.6 3.6',
  ],
  list: ['M8 6h12', 'M8 12h12', 'M8 18h12', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
  message: [
    'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.5 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  ],

  // ── appearance and language ──
  sun: [
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    'M12 2.5v2',
    'M12 19.5v2',
    'M2.5 12h2',
    'M19.5 12h2',
    'M5.3 5.3l1.4 1.4',
    'M17.3 17.3l1.4 1.4',
    'M18.7 5.3l-1.4 1.4',
    'M6.7 17.3l-1.4 1.4',
  ],
  moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
  monitor: [
    'M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
    'M8 21h8',
    'M12 17v4',
  ],
  languages: [
    'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
    'M3 12h18',
    'M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z',
  ],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof ICON_PATHS;

/** Every name the set draws, for the kit reference and the tests. */
export const ICON_NAMES = Object.keys(ICON_PATHS) as IconName[];

interface IconProps {
  name: IconName;
  /** Rendered size in px. CSS may override it (the kit classes do). */
  size?: number;
  className?: string;
  /** Only for an icon with no text beside it: makes it a labelled image. */
  title?: string;
}

export default function Icon({ name, size = 20, className, title }: IconProps) {
  const classes = className === undefined ? 'admin-icon' : 'admin-icon ' + className;
  const paths = ICON_PATHS[name].map((d) => <path key={d} d={d} />);

  if (title === undefined) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className={classes}
      >
        {paths}
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={title}
      focusable="false"
      className={classes}
    >
      {paths}
    </svg>
  );
}
