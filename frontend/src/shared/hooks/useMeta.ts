import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/lib/api";
import type { Meta } from "@/shared/api/types";

export const metaKeys = { all: ["meta"] as const };

export function useMeta() {
  return useQuery({
    queryKey: metaKeys.all,
    queryFn: ({ signal }) => api.get<Meta>("/meta", { signal }),
    staleTime: Infinity,
  });
}
