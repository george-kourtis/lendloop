import { describe, expect, it } from "vitest";
import {
  isIsoDate,
  rangesOverlap,
  todayUtc,
  validateLoanDates,
} from "../convex/lib/dates";
import { memberToday, publicToday } from "../convex/lib/today";
import { localDate } from "../lib/localDate";

describe("dates (UTC)", () => {
  it("todayUtc uses UTC, not the server's local timezone", () => {
    // 23:30 on Dec 4 in New York is already Dec 5 in UTC.
    expect(todayUtc(Date.parse("2026-12-05T04:30:00Z"))).toBe("2026-12-05");
  });

  it("rejects impossible calendar dates", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-2-3")).toBe(false);
    // Out-of-range month/day is an invalid Date: must return false, not throw.
    expect(isIsoDate("2026-13-45")).toBe(false);
    expect(isIsoDate("2026-00-10")).toBe(false);
    expect(isIsoDate("2024-02-29")).toBe(true);
  });

  it("treats ranges as inclusive", () => {
    const a = { startDate: "2026-12-10", endDate: "2026-12-12" };
    expect(
      rangesOverlap(a, { startDate: "2026-12-12", endDate: "2026-12-14" }),
    ).toBe(true);
    expect(
      rangesOverlap(a, { startDate: "2026-12-13", endDate: "2026-12-14" }),
    ).toBe(false);
  });

  it("validates loan ranges", () => {
    const today = "2026-12-04";
    expect(validateLoanDates("2026-12-04", "2026-12-04", today)).toBeNull();
    expect(validateLoanDates("2026-12-03", "2026-12-05", today)).toMatch(
      /past/,
    );
    expect(validateLoanDates("2026-12-06", "2026-12-05", today)).toMatch(
      /on or after/,
    );
    expect(validateLoanDates("2026-12-04", "2027-01-02", today)).toBeNull(); // 30 days
    expect(validateLoanDates("2026-12-04", "2027-01-03", today)).toMatch(
      /at most 30/,
    );
  });
});

describe("a member's own date (memberToday)", () => {
  const at = (iso: string) => Date.parse(iso);

  it("accepts the dates that are today somewhere on Earth right now", () => {
    // 01:00 UTC on 5 Dec: still 4 Dec in Hawaii, already 5 Dec in Athens.
    const early = at("2026-12-05T01:00:00Z");
    expect(memberToday("2026-12-04", early)).toBe("2026-12-04");
    expect(memberToday("2026-12-05", early)).toBe("2026-12-05");
    // 11:00 UTC: 4 Dec at UTC-12, 6 Dec at UTC+14.
    const midday = at("2026-12-05T11:00:00Z");
    for (const d of ["2026-12-04", "2026-12-05", "2026-12-06"])
      expect(memberToday(d, midday)).toBe(d);
    // 20:00 UTC: already 6 Dec at UTC+14.
    expect(memberToday("2026-12-06", at("2026-12-05T20:00:00Z"))).toBe(
      "2026-12-06",
    );
    expect(memberToday(undefined, early)).toBe("2026-12-05"); // UTC
  });

  it("refuses a date it is nowhere, even one within a day of UTC", () => {
    const cases: [string, string][] = [
      ["2026-12-05T20:00:00Z", "2026-12-04"], // yesterday nowhere at 20:00
      ["2026-12-05T01:00:00Z", "2026-12-06"], // tomorrow nowhere yet at 01:00
      ["2026-12-05T11:00:00Z", "2026-12-07"],
      ["2026-12-05T11:00:00Z", "2026-13-01"],
      ["2026-12-05T11:00:00Z", "today"],
    ];
    for (const [now, date] of cases)
      expect(() => memberToday(date, at(now)), `${date} at ${now}`).toThrow(
        /date looks wrong/,
      );
  });
});

describe("the landing page's date (publicToday)", () => {
  const now = Date.parse("2026-12-05T20:00:00Z");

  it("uses the viewer's date when it is today somewhere", () => {
    expect(publicToday("2026-12-06", now)).toBe("2026-12-06");
  });

  it("falls back to the UTC date for a date far off, rather than failing", () => {
    // Otherwise the landing page could be asked which tools are booked
    // next month.
    expect(publicToday("2027-01-20", now)).toBe("2026-12-05");
    expect(publicToday("2026-12-04", now)).toBe("2026-12-05");
  });

  it("rejects something that isn't a date", () => {
    expect(() => publicToday("soon", now)).toThrow(/Invalid date/);
  });
});

describe("local dates (the member's today in the app)", () => {
  it("uses the device's calendar date, not UTC's", () => {
    const ms = Date.parse("2026-12-04T23:30:00Z");
    const d = new Date(ms);
    const expected = [d.getFullYear(), d.getMonth() + 1, d.getDate()]
      .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0"))
      .join("-");
    expect(localDate(ms)).toBe(expected);
  });
});
