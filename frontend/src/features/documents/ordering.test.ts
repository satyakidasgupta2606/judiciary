import { describe, expect, it } from "vitest";
import { placeSummariesUnderOriginals } from "./ordering";
import type { Document } from "./types";

const doc = (filename: string, summaryOf: string | null = null) =>
  ({
    id: filename,
    filename,
    category: "acts",
    embedding_status: "embedded",
    summary_of: summaryOf,
  }) as Document;

describe("placeSummariesUnderOriginals", () => {
  it("puts each summary straight after its original", () => {
    const listed = placeSummariesUnderOriginals([
      doc("B - Summary.txt", "B.pdf"),
      doc("A.pdf"),
      doc("B.pdf"),
      doc("Z - Summary.txt", "Z.pdf"), // original not in this list: stays, still marked
    ]);
    expect(
      listed.map(({ document, isSummary }) => `${document.filename}${isSummary ? " (summary)" : ""}`),
    ).toEqual(["A.pdf", "B.pdf", "B - Summary.txt (summary)", "Z - Summary.txt (summary)"]);
    expect(listed.map((item) => [item.hasSummary, item.underOriginal])).toEqual([
      [false, null],
      [true, null], // B gets a Summary button...
      [false, "B.pdf"], // ...which shows this row
      [false, null], // its original isn't listed: always shown
    ]);
  });
});
