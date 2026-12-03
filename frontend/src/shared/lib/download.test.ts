import { describe, expect, it } from "vitest";
import { getFilenameFromDisposition } from "./download";

describe("getFilenameFromDisposition", () => {
  it("prefers the UTF-8 filename when both forms are present", () => {
    const header = `attachment; filename="a.pdf"; filename*=UTF-8''Day%201%20%E2%80%94%20order.pdf`;
    expect(getFilenameFromDisposition(header)).toBe("Day 1 — order.pdf");
  });

  it("reads the plain filename when there is no UTF-8 form", () => {
    expect(getFilenameFromDisposition('attachment; filename="plain.pdf"')).toBe("plain.pdf");
    expect(getFilenameFromDisposition(null)).toBeUndefined();
  });
});
