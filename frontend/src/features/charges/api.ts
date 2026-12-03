import { api } from "@/shared/lib/api";
import type { Charges, ChargesUpdate } from "./types";

export const chargesApi = {
  get: (signal?: AbortSignal) => api.get<Charges>("/charges", { signal }),
  update: (body: ChargesUpdate) => api.put<Charges>("/charges", body),
};
