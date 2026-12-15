// i18n/formatters.ts — every Intl formatter the app uses, built ONCE per
// locale and style. Building an Intl.NumberFormat / DateTimeFormat is far more
// expensive than using one (locale data lookup, option resolution), and screens
// format dozens of figures per render; useI18n used to build a new formatter
// for every single figure. Output is unchanged: same locales, same options.
//
// A DateTimeFormat fixes the device time zone when it is built. The app runs in
// one zone (Asia/Dhaka), so caching for the life of the process is safe.
//
// Digits are always 0-9 (founder, 2026-12-15: "সংখ্যা 123"): the Bengali
// formatters keep Bengali month and weekday names and the lakh grouping, and
// their output passes through latinDigits.

export type FormatterLocale = "bn" | "en";

export interface NumberText {
  format(value: number): string;
}

export interface DateText {
  format(value: Date | number): string;
}

const BENGALI_DIGIT = /[০-৯]/g;
const BENGALI_ZERO = "০".charCodeAt(0);

/** Bengali digits ০-৯ written as 0-9; every other character is kept. */
export function latinDigits(text: string): string {
  return text.replace(BENGALI_DIGIT, (digit) => String(digit.charCodeAt(0) - BENGALI_ZERO));
}

function latinNumbers(locale: FormatterLocale, formatter: Intl.NumberFormat): NumberText {
  return locale === "bn" ? { format: (value) => latinDigits(formatter.format(value)) } : formatter;
}

function latinDates(locale: FormatterLocale, formatter: Intl.DateTimeFormat): DateText {
  return locale === "bn" ? { format: (value) => latinDigits(formatter.format(value)) } : formatter;
}

const formatters = new Map<string, NumberText | DateText>();

function cached<T extends NumberText | DateText>(key: string, create: () => T): T {
  const existing = formatters.get(key);
  if (existing) return existing as T;
  const created = create();
  formatters.set(key, created);
  return created;
}

// en-IN gives the Bangladeshi lakh/crore grouping (1,00,000); Intl has no en-BD
// number grouping of its own (DECISIONS.md).
const numberTag = (locale: FormatterLocale) => (locale === "bn" ? "bn-BD" : "en-IN");
const dateTag = (locale: FormatterLocale) => (locale === "bn" ? "bn-BD" : "en-BD");

export function numberFormatter(locale: FormatterLocale): NumberText {
  return cached(`number|${locale}`, () => latinNumbers(locale, new Intl.NumberFormat(numberTag(locale))));
}

export function moneyFormatter(locale: FormatterLocale): NumberText {
  return cached(`money|${locale}`, () =>
    latinNumbers(
      locale,
      new Intl.NumberFormat(numberTag(locale), { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    ),
  );
}

export function percentFormatter(locale: FormatterLocale, signDisplay: "auto" | "always"): NumberText {
  return cached(`percent|${locale}|${signDisplay}`, () =>
    latinNumbers(
      locale,
      new Intl.NumberFormat(dateTag(locale), { style: "percent", maximumFractionDigits: 0, signDisplay }),
    ),
  );
}

export function dayMonthFormatter(locale: FormatterLocale): DateText {
  return cached(`dayMonth|${locale}`, () =>
    latinDates(locale, new Intl.DateTimeFormat(dateTag(locale), { day: "numeric", month: "short" })),
  );
}

export function dateTimeFormatter(locale: FormatterLocale): DateText {
  return cached(`dateTime|${locale}`, () =>
    latinDates(locale, new Intl.DateTimeFormat(dateTag(locale), { dateStyle: "medium", timeStyle: "short" })),
  );
}

// The calendar (components/ui/DateField.tsx) works on calendar dates built at
// UTC midnight, so these format in UTC: a stored "2027-01-15" always reads as
// the 15th, whatever the device zone.
// English is pinned to en-GB here: Bangladesh writes the day first
// ("15 Jan 2027"), while en-BD falls back to US order ("Jan 15, 2027") on some
// ICU builds.
export function calendarDateFormatter(locale: FormatterLocale): DateText {
  return cached(`calendarDate|${locale}`, () =>
    latinDates(
      locale,
      new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }),
    ),
  );
}

export function monthYearFormatter(locale: FormatterLocale): DateText {
  return cached(`monthYear|${locale}`, () =>
    latinDates(locale, new Intl.DateTimeFormat(dateTag(locale), { month: "long", year: "numeric", timeZone: "UTC" })),
  );
}

export function weekdayFormatter(locale: FormatterLocale): DateText {
  return cached(`weekday|${locale}`, () =>
    latinDates(locale, new Intl.DateTimeFormat(dateTag(locale), { weekday: "narrow", timeZone: "UTC" })),
  );
}

export function timeFormatter(locale: FormatterLocale): DateText {
  return cached(`time|${locale}`, () =>
    latinDates(locale, new Intl.DateTimeFormat(dateTag(locale), { hour: "2-digit", minute: "2-digit" })),
  );
}
