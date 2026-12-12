import type { Turn } from "./types";

type RetrievalUsed = NonNullable<Turn["retrieval"]>;

/** One line for the settings an answer was made with (LangChain §5.11: compare and reproduce),
 *  e.g. "8 chunks · MMR, variety 60% · No re-ranking · 32 searched", or
 *  "Sent everything, chosen automatically: 24,274 characters". */
export function describeRetrieval(used: RetrievalUsed): string {
  const how = used.material_mode === "auto" ? ", chosen automatically" : "";
  if (used.material_sent === "documents") {
    // "Read whole: 78 cleaned documents, 3,484,903 characters in 35 groups · 1,200,000 of 3,500,000 input tokens cached"
    const what = used.document_source === "summaries" ? "saved summaries" : "cleaned documents";
    const cached = used.cached_tokens
      ? ` · ${used.cached_tokens.toLocaleString("en-IN")} of ${(used.input_tokens ?? 0).toLocaleString("en-IN")} input tokens cached`
      : "";
    const groups = used.group_count === 1 ? "1 group" : `${used.group_count ?? "?"} groups`;
    return `Read whole: ${used.document_count ?? "?"} ${what}, ${(used.sent_chars ?? 0).toLocaleString("en-IN")} characters in ${groups}${cached}`;
  }
  if (used.material_sent === "all") {
    const total = (used.material_chars ?? 0).toLocaleString("en-IN");
    const sent = (used.sent_chars ?? 0).toLocaleString("en-IN");
    return (used.sent_chars ?? 0) < (used.material_chars ?? 0)
      ? `Sent everything${how}: ${sent} of ${total} characters (the rest cut)`
      : `Sent everything${how}: ${sent} characters`;
  }
  const searched =
    used.material_sent === "summaries"
      ? `Searched ${used.summary_count ?? "the"} saved summar${used.summary_count === 1 ? "y" : "ies"} · `
      : how
        ? `Searched${how} · `
        : "";
  const search = used.search_type === "mmr" ? `MMR, variety ${used.mmr_variety ?? 50}%` : "Similarity";
  const ranking = used.rerank_model_label
    ? `${used.rerank_model_label} (best of ${used.rerank_pool_count ?? used.searched_count})`
    : "No re-ranking";
  return `${searched}${used.chunk_count ?? "?"} chunks · ${search} · ${ranking} · ${used.searched_count ?? "?"} searched`;
}
