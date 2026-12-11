import { describe, expect, it } from "vitest";
import { addDays, addMonths, formatDuration, getEndTime, getMonthWeeks, isIsoDate } from "./dates";

describe("roster dates", () => {
  it("lays a month out in Monday-first weeks", () => {
    const weeks = getMonthWeeks("2026-12"); // 1 Dec 2026 is a Tuesday
    expect(weeks[0]?.[0]).toBe("2026-11-30");
    expect(weeks.at(-1)?.at(-1)).toBe("2027-01-03");
    expect(weeks).toHaveLength(5);
    expect(getMonthWeeks("2027-02")).toHaveLength(4); // 1 Feb 2027 is a Monday; 28 days
  });

  it("steps days and months across year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
  });

  it("checks dates and works out end times and durations", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-12-04")).toBe(true);
    expect(getEndTime("10:30", 45)).toBe("11:15");
    expect(formatDuration(90)).toBe("1 h 30 min");
    expect(formatDuration(120)).toBe("2 h");
  });
});
