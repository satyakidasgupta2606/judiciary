import type { components } from "@/shared/api/schema";

export type DocumentEmbedding = components["schemas"]["DocumentEmbeddingRead"];
export type DocumentEmbeddings = components["schemas"]["DocumentEmbeddingsRead"];
export type EmbeddingJobCreate = components["schemas"]["EmbeddingJobCreate"];
export type EmbeddingFailure = { category: string; filename: string; message: string };
