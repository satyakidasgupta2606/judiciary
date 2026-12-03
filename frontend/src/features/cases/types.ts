import type { components } from "@/shared/api/schema";

export type Case = components["schemas"]["CaseRead"];
export type CaseCreate = components["schemas"]["CaseCreate"];
export type CaseUpdate = components["schemas"]["CaseUpdate"];
export type CasePage = components["schemas"]["Page_CaseRead_"];
export type Court = CaseCreate["court"];
