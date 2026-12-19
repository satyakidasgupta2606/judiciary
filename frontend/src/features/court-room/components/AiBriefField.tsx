import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { joinApi, joinKeys } from "@/features/join/api";
import { Button } from "@/shared/components/Button";

const SAVE_AFTER_MS = 800; // saved this long after the advocate stops typing
const MAX_CHARS = 4_000; // AI_BRIEF_MAX_CHARS on the server

/** The advocate's points for their AI advocate: what to argue, stress, correct or answer, and
 *  facts from their brief. Private to them; saved as they type, and used the next time the AI
 *  argues or answers the bench for them. */
export function AiBriefField({ token }: { token: string }) {
  const id = useId();
  const queryClient = useQueryClient();
  const saved = useQuery({
    queryKey: joinKeys.brief(token),
    queryFn: ({ signal }) => joinApi.brief(token, signal),
  });
  const [text, setText] = useState<string | null>(null); // null: not edited here yet
  const timer = useRef<number | undefined>(undefined);
  const save = useMutation({
    mutationFn: (value: string) => joinApi.saveBrief(token, value),
    onSuccess: (data) => queryClient.setQueryData(joinKeys.brief(token), data),
  });
  const value = text ?? saved.data?.text ?? "";
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function change(next: string) {
    setText(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => save.mutate(next), SAVE_AFTER_MS);
  }

  const isUnsaved = text !== null && text.trim() !== (saved.data?.text ?? "");
  const status = save.isError
    ? "Couldn't save: try again."
    : save.isPending || isUnsaved
      ? "Saving…"
      : value.trim()
        ? "Saved: the AI uses these the next time it argues or answers for you."
        : "";
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-label-large text-on-surface">
        Points for the AI (only you see these)
      </label>
      <textarea
        id={id}
        rows={4}
        maxLength={MAX_CHARS}
        value={value}
        disabled={saved.isPending}
        placeholder="e.g. Correct Mr. Dwivedi: ECI never accepted Aadhaar alone, only with one of the 11 documents."
        onChange={(event) => change(event.target.value)}
        className="min-h-24 resize-y rounded-medium border border-outline bg-surface px-3 py-2 text-body-medium text-on-surface placeholder:text-on-surface-variant focus-visible:outline-2 focus-visible:outline-primary"
      />
      <div className="flex min-h-9 items-center gap-2">
        <p role="status" className="flex-1 text-body-small text-on-surface-variant">
          {status}
        </p>
        {value ? (
          <Button type="button" variant="text" icon="close" onClick={() => change("")}>
            Clear
          </Button>
        ) : null}
      </div>
    </div>
  );
}
