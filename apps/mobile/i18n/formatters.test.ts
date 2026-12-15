import { describe, expect, it, vi } from "vitest";
import {
  calendarDateFormatter,
  dateTimeFormatter,
  dayMonthFormatter,
  latinDigits,
  moneyFormatter,
  monthYearFormatter,
  numberFormatter,
  percentFormatter,
  timeFormatter,
  weekdayFormatter,
} from "./formatters";

const when = new Date("2026-11-21T09:05:00+06:00");

describe("cached Intl formatters", () => {
  it("format exactly like a freshly built formatter with the same locale and options", () => {
    expect(numberFormatter("en").format(1234567)).toBe(new Intl.NumberFormat("en-IN").format(1234567));
    expect(numberFormatter("bn").format(1234567)).toBe(latinDigits(new Intl.NumberFormat("bn-BD").format(1234567)));
    expect(moneyFormatter("en").format(100000.5)).toBe(
      new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(100000.5),
    );
    expect(percentFormatter("en", "always").format(0.12)).toBe(
      new Intl.NumberFormat("en-BD", { style: "percent", maximumFractionDigits: 0, signDisplay: "always" }).format(0.12),
    );
    expect(dayMonthFormatter("bn").format(when)).toBe(
      latinDigits(new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short" }).format(when)),
    );
    expect(dateTimeFormatter("en").format(when)).toBe(
      new Intl.DateTimeFormat("en-BD", { dateStyle: "medium", timeStyle: "short" }).format(when),
    );
    expect(timeFormatter("en").format(when)).toBe(
      new Intl.DateTimeFormat("en-BD", { hour: "2-digit", minute: "2-digit" }).format(when),
    );
  });

  it("keeps the lakh grouping for money in English (1,00,000.00)", () => {
    expect(moneyFormatter("en").format(100000)).toBe("1,00,000.00");
  });
});

// Founder, 2026-12-15: "সংখ্যা 123" - English digits everywhere, money and dates
// included, while month and weekday names stay Bengali.
describe("Bengali screens write digits as 123", () => {
  const BENGALI_DIGIT = /[০-৯]/;

  it("turns every Bengali digit into its English digit and leaves the rest alone", () => {
    expect(latinDigits("০১২৩৪৫৬৭৮৯")).toBe("0123456789");
    expect(latinDigits("৳১,২৫০.০০ বাকি")).toBe("৳1,250.00 বাকি");
    expect(latinDigits("Napa 500")).toBe("Napa 500");
    expect(latinDigits("")).toBe("");
  });

  it("formats numbers, money and percentages with English digits and lakh grouping", () => {
    expect(numberFormatter("bn").format(1234567)).toBe("12,34,567");
    expect(moneyFormatter("bn").format(100000.5)).toBe("1,00,000.50");
    expect(percentFormatter("bn", "auto").format(0.12)).not.toMatch(BENGALI_DIGIT);
    expect(percentFormatter("bn", "auto").format(0.12)).toContain("12");
  });

  it("formats every date and time with English digits", () => {
    const calendarDay = Date.UTC(2027, 0, 15);
    const outputs = [
      dayMonthFormatter("bn").format(when),
      dateTimeFormatter("bn").format(when),
      timeFormatter("bn").format(when),
      calendarDateFormatter("bn").format(calendarDay),
      monthYearFormatter("bn").format(calendarDay),
      weekdayFormatter("bn").format(calendarDay),
    ];
    for (const output of outputs) expect(output).not.toMatch(BENGALI_DIGIT);
    expect(calendarDateFormatter("bn").format(calendarDay)).toContain("15");
    expect(calendarDateFormatter("bn").format(calendarDay)).toContain("2027");
  });

  it("keeps the month name Bengali", () => {
    expect(monthYearFormatter("bn").format(Date.UTC(2027, 0, 15))).toMatch(/[ঀ-৿]/);
  });

  it("builds each formatter once per locale and style", () => {
    const spy = vi.spyOn(Intl, "NumberFormat");
    numberFormatter("en");
    numberFormatter("bn");
    percentFormatter("bn", "auto");
    const built = spy.mock.calls.length;
    for (let index = 0; index < 50; index += 1) {
      numberFormatter("en").format(index);
      numberFormatter("bn").format(index);
      percentFormatter("bn", "auto").format(index / 100);
    }
    expect(spy.mock.calls.length).toBe(built);
    expect(numberFormatter("en")).toBe(numberFormatter("en"));
    expect(numberFormatter("en")).not.toBe(numberFormatter("bn"));
    expect(percentFormatter("en", "auto")).not.toBe(percentFormatter("en", "always"));
    spy.mockRestore();
  });
});
