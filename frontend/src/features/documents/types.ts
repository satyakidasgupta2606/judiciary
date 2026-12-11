import type { components } from "@/shared/api/schema";

export type Document = components["schemas"]["DocumentRead"];
export type DocumentPage = components["schemas"]["Page_DocumentRead_"];
export type DocumentUpload = components["schemas"]["DocumentUploadRead"];
export type EmbeddingStatus = Document["embedding_status"];
export type Folder = components["schemas"]["FolderRead"];
export type DocumentSummary = components["schemas"]["SummaryRead"];
export type SummaryPromptCall = components["schemas"]["SummaryPromptCall-Output"];
export type SummaryPrompt = components["schemas"]["SummaryPromptRead"];
