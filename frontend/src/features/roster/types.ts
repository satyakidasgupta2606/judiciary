import type { components } from "@/shared/api/schema";

export type Hearing = components["schemas"]["HearingRead"];
export type HearingCreate = components["schemas"]["HearingCreate"];
export type HearingReschedule = components["schemas"]["HearingReschedule"];
export type CauselistType = HearingCreate["causelist_type"];
export type HearingUpdate = components["schemas"]["HearingUpdate"];
