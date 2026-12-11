import { describe, expect, it } from "vitest";
import { toSocketUrl } from "./useLiveDictation";

describe("toSocketUrl", () => {
  it("uses the page's host, ws on http and wss on https", () => {
    expect(toSocketUrl("/join/t/live-dictation", "http://localhost:5173/join/t")).toBe(
      "ws://localhost:5173/api/v1/join/t/live-dictation",
    );
    expect(toSocketUrl("/join/t/live-dictation", "https://judiciary.example.in/court-room")).toBe(
      "wss://judiciary.example.in/api/v1/join/t/live-dictation",
    );
  });
});
