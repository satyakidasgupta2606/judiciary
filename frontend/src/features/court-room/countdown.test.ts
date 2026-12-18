import { describe, expect, it } from "vitest";
import { describeTimeLeft, formatCountdown } from "./countdown";

describe("countdown", () => {
  it("writes the time left, and the time over once it's up", () => {
    expect(formatCountdown(754)).toBe("12:34");
    expect(formatCountdown(5)).toBe("0:05");
    expect(formatCountdown(3725)).toBe("1:02:05");
    expect(describeTimeLeft(299)).toBe("4:59 left");
    expect(describeTimeLeft(0)).toBe("Time's up");
    expect(describeTimeLeft(-65)).toBe("Time's up · 1:05 over");
  });
});
