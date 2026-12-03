import type { JobRead } from "@/shared/api/types";
import { api, createIdempotencyKey, encodeSegment } from "@/shared/lib/api";
import { saveFile } from "@/shared/lib/download";
import type { Analysis, AnalysisCreate, Judgement } from "./types";

const casePath = (caseId: string) => `/cases/${encodeSegment(caseId)}`;

export const analysesApi = {
  listJudgements: (caseId: string, signal?: AbortSignal) =>
    api.get<Judgement[]>(`${casePath(caseId)}/judgements`, { signal }),
  list: (caseId: string, judgementFilename: string, signal?: AbortSignal) =>
    api.get<Analysis[]>(
      `${casePath(caseId)}/analyses?judgement_filename=${encodeSegment(judgementFilename)}`,
      {
        signal,
      },
    ),
  start: (caseId: string, body: AnalysisCreate) =>
    api.post<JobRead>(`${casePath(caseId)}/analyses`, body, {
      headers: { "Idempotency-Key": createIdempotencyKey() },
    }),
  delete: (caseId: string, analysisId: string) =>
    api.delete(`${casePath(caseId)}/analyses/${encodeSegment(analysisId)}`),
  downloadPdf: (caseId: string, analysisId: string) =>
    saveFile(`${casePath(caseId)}/analyses/${encodeSegment(analysisId)}/pdf`, "judgement-analysis.pdf"),
};
