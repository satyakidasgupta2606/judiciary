import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { joinApi, joinKeys, type HumanPoints } from "@/features/join/api";
import { Button } from "@/shared/components/Button";
import { ErrorNotice } from "@/shared/components/ErrorNotice";
import { useAiModel } from "../useAiModel";

const localTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const SAVE_AFTER_MS = 800; // saved this long after the advocate stops typing
const MAX_CHARS = 6_000; // HUMAN_POINTS_MAX_CHARS on the server
const AUTO_KEY = "judiciary.review_my_arguments"; // "off": no AI review after each argument

function readAuto(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== "off";
  } catch {
    return true;
  }
}

/** Points for the Human: the advocate's own notes for their next turn, private to them and saved
 *  as they type. After each argument they make (or on Review with AI), the AI reviews it against
 *  the case documents and the hearing and rewrites the notes: theirs kept, its additions and
 *  tweaks marked AI; Undo puts the notes back as they were. */
export function HumanPointsField({
  token,
  reviewAfter,
  between,
}: {
  token: string;
  reviewAfter: number;
  /** Shown between Always AI reviews and Review with AI (Prompt and Passages). */
  between?: ReactNode;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const aiModel = useAiModel();
  const saved = useQuery({
    queryKey: joinKeys.humanPoints(token),
    queryFn: ({ signal }) => joinApi.humanPoints(token, signal),
  });
  const [text, setText] = useState<string | null>(null); // null: not edited here since last loaded
  const [isAuto, setIsAuto] = useState(readAuto);
  const timer = useRef<number | undefined>(undefined);
  const keep = (data: HumanPoints) => queryClient.setQueryData(joinKeys.humanPoints(token), data);
  const save = useMutation({
    mutationFn: (value: string) => joinApi.saveHumanPoints(token, value),
    onSuccess: keep,
  });
  const review = useMutation({
    mutationFn: () =>
      joinApi.reviewHumanPoints(token, {
        model_id: aiModel.modelId,
        ...(aiModel.thinking.level ? { thinking_level: aiModel.thinking.level } : {}),
      }),
    onSuccess: (data) => {
      window.clearTimeout(timer.current);
      setText(null); // show the AI's version
      keep(data);
    },
  });
  const value = text ?? saved.data?.text ?? "";
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // After each argument the advocate makes (reviewAfter goes up), the AI reviews it.
  const lastReviewed = useRef(reviewAfter);
  useEffect(() => {
    if (reviewAfter === lastReviewed.current) return;
    lastReviewed.current = reviewAfter;
    if (isAuto && aiModel.modelId) review.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new argument is made
  }, [reviewAfter]);

  function change(next: string) {
    setText(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => save.mutate(next), SAVE_AFTER_MS);
  }

  function toggleAuto() {
    const isNowOn = !isAuto;
    setIsAuto(isNowOn);
    try {
      localStorage.setItem(AUTO_KEY, isNowOn ? "on" : "off");
    } catch {
      /* storage disabled */
    }
  }

  const data = saved.data;
  const previous = data?.reviewed_at ? data.previous_text : null;

  const isUnsaved = text !== null && text.trim() !== (data?.text ?? "");
  const status = review.isPending
    ? "The AI is reviewing your argument and updating your points…"
    : save.isError
      ? "Couldn't save: try again."
      : save.isPending || isUnsaved
        ? "Saving…"
        : data?.reviewed_at
          ? `The AI updated these at ${localTime(data.reviewed_at)}${data.model_label ? ` (${data.model_label})` : ""}: its points are marked AI.`
          : value.trim()
            ? "Saved."
            : "";
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-label-large text-on-surface">
        Points for the Human (only you see these)
      </label>
      <textarea
        id={id}
        rows={4}
        maxLength={MAX_CHARS}
        value={value}
        disabled={saved.isPending || review.isPending}
        placeholder="Your notes for your next turn. After each argument you make, the AI reviews it and adds points (marked AI)."
        onChange={(event) => change(event.target.value)}
        className="min-h-24 resize-y rounded-medium border border-outline bg-surface px-3 py-2 text-body-medium text-on-surface placeholder:text-on-surface-variant focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
      />
      <p role="status" className="min-h-5 text-body-small text-on-surface-variant">
        {status}
      </p>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-body-small text-on-surface">
          <input type="checkbox" checked={isAuto} onChange={toggleAuto} className="size-4 accent-primary" />
          Always AI reviews
        </label>
        <div className="mr-auto flex flex-wrap items-center gap-x-3">{between}</div>
        {typeof previous === "string" ? (
          <Button
            type="button"
            variant="text"
            icon="undo"
            disabled={review.isPending}
            onClick={() => {
              window.clearTimeout(timer.current);
              setText(null);
              save.mutate(previous);
            }}
          >
            Undo AI changes
          </Button>
        ) : null}
        <Button
          type="button"
          variant="tonal"
          icon="smartToy"
          isLoading={review.isPending}
          disabledReason={aiModel.modelId ? null : "No AI model is enabled"}
          onClick={() => review.mutate()}
        >
          Review with AI
        </Button>
      </div>
      <ErrorNotice error={review.error} title="The AI couldn't review" />
    </div>
  );
}
