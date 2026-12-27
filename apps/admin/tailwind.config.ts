// Admin day/night colors come from theme/palette.json; shared radius tokens
// still come directly from @muthoy/constants, without its TS barrel.
//
// Font families are CSS VARIABLES, not font-name strings (CLAUDE.md rule 6):
// app/layout.tsx binds them via next/font. `font-mono` is money (DM Mono),
// `font-sans` is everything else (Plus Jakarta Sans). Both stacks end with the
// Bengali variable, so Latin letters and digits always come from the Latin
// face and only Bengali script (and the taka sign) falls through to it.
import type { Config } from 'tailwindcss';
import plugin from 'tailwindcss/plugin';
import palette from './theme/palette.json';
import radius from '@muthoy/constants/src/tokens/radius.json';

const color = (name: keyof typeof palette.day) => `rgb(var(--admin-${name}) / <alpha-value>)`;
const variables = (mode: keyof typeof palette) => Object.fromEntries(
  Object.entries(palette[mode]).map(([key, hex]) => [
    `--admin-${key}`,
    [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)).join(' '),
  ]),
);

// Depth. Day mode lifts white cards with a soft green-tinted shadow; night
// mode leans on hairline borders, so its shadows are nearly invisible.
const shadows = {
  day: {
    '--admin-shadow-card': '0 1px 2px rgb(16 24 40 / 0.04), 0 12px 32px -16px rgb(6 95 70 / 0.22)',
    '--admin-shadow-lift': '0 2px 4px rgb(16 24 40 / 0.06), 0 22px 44px -18px rgb(6 95 70 / 0.34)',
  },
  night: {
    '--admin-shadow-card': '0 1px 2px rgb(0 0 0 / 0.28)',
    '--admin-shadow-lift': '0 2px 6px rgb(0 0 0 / 0.4), 0 18px 36px -22px rgb(0 0 0 / 0.6)',
  },
} as const;

const config: Config = {
  // Component classes in app/globals.css are kept only when a class from their
  // selector appears, written out in full, in one of these files. Never build
  // an `admin-*` class name by joining strings, and never keep one only in
  // lib/ or i18n/: use a `data-*` attribute for a variant instead.
  content: ['./app/**/*.{js,jsx,ts,tsx}', './components/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          green: color('green'),
          deepGreen: color('accent'),
          softGreen: color('soft'),
        },
        richBlack: color('ink'),
        midGray: color('muted'),
        canvas: color('canvas'),
        offWhite: color('subtle'),
        success: color('success'),
        error: color('error'),
        warning: color('warning'),
        warningBg: color('warningBg'),
        errorBg: color('errorBg'),
        info: color('info'),
        infoBg: color('infoBg'),
        // A solid destructive surface (white text on it), unlike `error`,
        // which is a text colour that turns light in night mode.
        danger: color('danger'),
        hero: color('hero'),
        heroDeep: color('heroDeep'),
        onHero: color('onHero'),
        // Charts. Series order is fixed: never cycle, never add a seventh.
        grid: color('grid'),
        axis: color('axis'),
        series: {
          1: color('series1'),
          2: color('series2'),
          3: color('series3'),
          4: color('series4'),
          5: color('series5'),
          6: color('series6'),
        },
        // One hue, light to dark: ordered data only.
        ramp: {
          1: color('ramp1'),
          2: color('ramp2'),
          3: color('ramp3'),
          4: color('ramp4'),
        },
      },
      // Background white is a surface; white foreground remains white on CTA buttons.
      backgroundColor: { white: color('surface'), black: color('line'), brand: { deepGreen: color('primary') }, red: { 50: color('errorBg') } },
      borderColor: { black: color('line'), red: { 300: color('error') } },
      textColor: { black: color('ink') },
      fontFamily: {
        sans: ['var(--font-plus-jakarta-sans)', 'var(--font-hind-siliguri)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-dm-mono)', 'var(--font-hind-siliguri)', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        // `--admin-leading` is 1.55, or 1.7 when the page is in Bengali.
        body: ['0.9375rem', { lineHeight: 'var(--admin-leading, 1.55)' }],
        small: ['0.8125rem', { lineHeight: 'var(--admin-leading, 1.55)' }],
      },
      borderRadius: {
        sm: `${radius.sm}px`,
        DEFAULT: `${radius.base}px`,
        md: `${radius.md}px`,
        lg: `${radius.lg}px`,
        xl: `${radius.xl}px`,
        control: '0.75rem',
        card: '1rem',
        hero: '1.25rem',
      },
      boxShadow: {
        card: 'var(--admin-shadow-card)',
        lift: 'var(--admin-shadow-lift)',
      },
    },
  },
  plugins: [plugin(({ addBase }) => addBase({
    ':root': { ...variables('day'), ...shadows.day, colorScheme: 'light' },
    '[data-theme="night"]': { ...variables('night'), ...shadows.night, colorScheme: 'dark' },
    '@media (prefers-color-scheme: dark)': {
      ':root:not([data-theme="day"])': { ...variables('night'), ...shadows.night, colorScheme: 'dark' },
    },
  }))],
};

export default config;
