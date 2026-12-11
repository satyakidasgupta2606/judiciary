import type { Document } from "./types";

export type ListedDocument = {
  document: Document;
  isSummary: boolean;
  /** Placed under this original: shown only while the original's Summary button is open. */
  underOriginal: string | null;
  /** An original with a saved summary placed under it: it gets a Summary button. */
  hasSummary: boolean;
};

/** Each saved summary straight after the document it summarises (indented there). A summary
 *  whose original isn't in this list stays where it is, always shown. */
export function placeSummariesUnderOriginals(documents: Document[]): ListedDocument[] {
  const filenames = new Set(documents.map((document) => document.filename));
  const summariesOf = new Map<string, Document[]>();
  for (const document of documents) {
    if (document.summary_of && filenames.has(document.summary_of)) {
      summariesOf.set(document.summary_of, [...(summariesOf.get(document.summary_of) ?? []), document]);
    }
  }
  const listed: ListedDocument[] = [];
  for (const document of documents) {
    if (document.summary_of && filenames.has(document.summary_of)) continue; // placed with its original
    const summaries = summariesOf.get(document.filename) ?? [];
    listed.push({
      document,
      isSummary: Boolean(document.summary_of),
      underOriginal: null,
      hasSummary: summaries.length > 0,
    });
    for (const summary of summaries) {
      listed.push({
        document: summary,
        isSummary: true,
        underOriginal: document.filename,
        hasSummary: false,
      });
    }
  }
  return listed;
}
