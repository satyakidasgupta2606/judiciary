/** Shared contract types (cross-feature). Feature-specific names live in each feature's types.ts. */
import type { components } from "./schema";

export type Meta = components["schemas"]["MetaRead"];
export type ModelOption = components["schemas"]["ModelRead"];
export type JobRead = components["schemas"]["JobRead"];
export type Page<T> = { items: T[]; next_cursor?: string | null };
