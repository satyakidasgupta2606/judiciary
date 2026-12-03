import { describe, expect, it } from "vitest";
import { isTargetActive, resolveTarget } from "./menu";

describe("resolveTarget", () => {
  it("opens the case section when a current case is set", () => {
    expect(resolveTarget({ kind: "case", section: "documents" }, "wp-c-640-2025")).toBe(
      "/cases/wp-c-640-2025/documents",
    );
    expect(resolveTarget({ kind: "case", section: "" }, "wp-c-640-2025")).toBe("/cases/wp-c-640-2025");
  });

  it("sends case sections to the case list when no case is chosen", () => {
    expect(resolveTarget({ kind: "case", section: "assistant" }, null)).toBe("/?next=assistant");
    expect(resolveTarget({ kind: "case", section: "" }, null)).toBe("/");
    expect(resolveTarget({ kind: "page", path: "/payment" }, null)).toBe("/payment");
  });
});

describe("isTargetActive", () => {
  it("matches Case Details exactly and not its sections", () => {
    const details = { kind: "case", section: "" } as const;
    expect(isTargetActive(details, "/cases/c1", "c1")).toBe(true);
    expect(isTargetActive(details, "/cases/c1/documents", "c1")).toBe(false);
    expect(isTargetActive({ kind: "case", section: "documents" }, "/cases/c1/documents", "c1")).toBe(true);
    expect(isTargetActive({ kind: "page", path: "/master/models" }, "/master/models/new", "c1")).toBe(false);
  });
});
