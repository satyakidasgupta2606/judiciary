import { api } from "@/shared/lib/api";
import type { ProfileUpdate, UsageSummary, User } from "./types";

export const usersApi = {
  getMe: (signal?: AbortSignal) => api.get<User>("/me", { signal }),
  updateProfile: (body: ProfileUpdate) => api.put<User>("/me/profile", body),
  getUsage: (signal?: AbortSignal) => api.get<UsageSummary>("/me/usage?limit=50", { signal }),
  deleteUsage: () => api.delete("/me/usage"),
};
