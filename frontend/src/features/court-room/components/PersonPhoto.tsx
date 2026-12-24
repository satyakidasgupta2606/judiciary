import { useEffect, useState } from "react";
import { joinApi } from "@/features/join/api";

/**
 * A judge's or advocate's photo (Master -> Judges / Advocates), small and round, beside their
 * name in the hearing. Nothing when they have none.
 */
export function PersonPhoto({
  token,
  name,
  judgeId,
  lawyerId,
}: {
  token: string;
  name: string;
  /** Their id in Master -> Judges, if a judge with a photo. */
  judgeId?: string | undefined;
  /** Their id in Master -> Advocates, if an advocate with a photo. */
  lawyerId?: string | undefined;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!judgeId && !lawyerId) {
      setUrl(null);
      return;
    }
    const controller = new AbortController();
    let made: string | null = null;
    const load = judgeId
      ? joinApi.judgePhoto(token, judgeId, controller.signal)
      : joinApi.advocatePhoto(token, lawyerId ?? "", controller.signal);
    load
      .then(({ blob }) => {
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [token, judgeId, lawyerId]);
  return url ? (
    <img
      src={url}
      alt={`Photo of ${name}`}
      className="size-9 self-center rounded-full object-cover ring-1 ring-outline-variant"
    />
  ) : null;
}
