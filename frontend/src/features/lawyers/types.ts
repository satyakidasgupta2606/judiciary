import type { components } from "@/shared/api/schema";

export type Lawyer = components["schemas"]["LawyerRead"];
export type LawyerCreate = components["schemas"]["LawyerCreate"];
/** One lawyer on one side of a case; inactive: no longer appearing for that side. */
export type CaseLawyer = components["schemas"]["CaseLawyer"];
