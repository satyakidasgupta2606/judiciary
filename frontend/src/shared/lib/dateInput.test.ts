import { describe, expect, it } from "vitest";
import { addDateSlashes, isDateValueValid, parseDisplayDate, toDisplayDate } from "./dateInput";

describe("dd/mm/yyyy dates", () => {
  it("reads day first, in the usual ways of writing it", () => {
    expect(parseDisplayDate("10/02/1962")).toBe("1962-02-10");
    expect(parseDisplayDate("1/2/1962")).toBe("1962-02-01");
    expect(parseDisplayDate("10-02-1962")).toBe("1962-02-10");
    expect(parseDisplayDate("10021962")).toBe("1962-02-10");
  });

  it("refuses half-typed and impossible dates", () => {
    expect(parseDisplayDate("10/02/19")).toBeNull();
    expect(parseDisplayDate("31/02/2026")).toBeNull();
    expect(parseDisplayDate("12/13/2026")).toBeNull();
    expect(isDateValueValid("")).toBe(true);
    expect(isDateValueValid("2026-12-04")).toBe(true);
    expect(isDateValueValid("31/02/2026")).toBe(false);
  });

  it("shows ISO dates day first and adds slashes while typing", () => {
    expect(toDisplayDate("2027-02-09")).toBe("09/02/2027");
    expect(toDisplayDate("10/0")).toBe("10/0");
    expect(addDateSlashes("1", "10")).toBe("10/");
    expect(addDateSlashes("10/0", "10/02")).toBe("10/02/");
    expect(addDateSlashes("10/", "10")).toBe("10"); // deleting: no slash added back
  });
});
