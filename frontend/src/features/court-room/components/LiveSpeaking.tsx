import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { joinKeys, type Speaking } from "@/features/join/api";
import { Icon } from "@/shared/components/Icon";
import { IconButton } from "@/shared/components/IconButton";
import { playChime } from "../chime";

const STALE_MS = 90_000; // config.SPEAKING_STALE_SECONDS

const SIDE_LABEL: Record<Speaking["side"], string> = {
  petitioner: "for the petitioner",
  respondent: "for the respondent",
};

/** One speaker's live words: the latest at the bottom, kept in view as they grow. */
function SpeakerCard({ speaking }: { speaking: Speaking }) {
  const [isOpen, setIsOpen] = useState(true);
  const textRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const element = textRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [speaking.text, isOpen]);

  return (
    <section
      aria-label={speaking.is_ai ? `The AI is arguing for ${speaking.name}` : `${speaking.name} is speaking`}
      className="shadow-lg pointer-events-auto flex w-[min(28rem,calc(100vw-2rem))] flex-col gap-2 rounded-large bg-surface-container-high p-4 text-on-surface ring-1 ring-outline-variant"
    >
      <div className="flex items-center gap-2">
        <span className="relative flex size-8 items-center justify-center rounded-full bg-primary text-on-primary">
          <Icon name={speaking.is_ai ? "smartToy" : "recordVoiceOver"} className="size-5" />
          <span className="absolute inset-0 animate-ping rounded-full bg-primary opacity-30 motion-reduce:hidden" />
        </span>
        <p className="min-w-0 flex-1 text-title-small">
          {speaking.is_ai ? `The AI is arguing for ${speaking.name}…` : `${speaking.name} is speaking…`}
          <span className="block text-body-small text-on-surface-variant">
            {SIDE_LABEL[speaking.side]}
            {speaking.is_ai ? ` · By AI${speaking.model_label ? ` · ${speaking.model_label}` : ""}` : ""}
          </span>
        </p>
        <IconButton
          icon={isOpen ? "keyboardArrowDown" : "keyboardArrowUp"}
          label={isOpen ? `Hide ${speaking.name}'s words` : `Show ${speaking.name}'s words`}
          onClick={() => setIsOpen((open) => !open)}
        />
      </div>
      {isOpen ? (
        <p ref={textRef} className="max-h-48 overflow-y-auto text-body-large whitespace-pre-wrap">
          {speaking.text}
        </p>
      ) : null}
    </section>
  );
}

/**
 * The words of an advocate dictating an argument, live, in a pop-up at the bottom right of
 * everyone else's screen ("Kapil Sibal is speaking…"); it goes when they save the argument
 * (it then appears in Arguments) or stop. Fed by the hearing's push (useHearingEvents).
 */
export function LiveSpeaking({
  token,
  viewerName,
  isChiming = false,
}: {
  token: string;
  viewerName: string;
  /** Judges: a chime when an advocate starts speaking (see chime.ts). */
  isChiming?: boolean;
}) {
  const speaking = useQuery<Record<string, Speaking>>({
    queryKey: joinKeys.speaking(token),
    queryFn: () => ({}), // never fetched: only pushed
    initialData: {},
    staleTime: Infinity,
  });
  // Words not updated for a while: the speaker's page closed without saying so.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  const others = Object.values(speaking.data).filter(
    (item) => item.name !== viewerName && now - new Date(item.at).getTime() < STALE_MS,
  );
  const names = others.map((item) => item.name).join("|");
  const heard = useRef<Set<string>>(new Set());
  useEffect(() => {
    const current = new Set(names ? names.split("|") : []);
    const isNew = [...current].some((name) => !heard.current.has(name));
    heard.current = current; // someone who stops and starts again chimes again
    if (isChiming && isNew) playChime();
  }, [names, isChiming]);
  return (
    <>
      <p className="sr-only" role="status">
        {others
          .map((item) => (item.is_ai ? `The AI is arguing for ${item.name}.` : `${item.name} is speaking.`))
          .join(" ")}
      </p>
      {others.length ? (
        <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex flex-col items-end gap-3">
          {others.map((item) => (
            <SpeakerCard key={item.name} speaking={item} />
          ))}
        </div>
      ) : null}
    </>
  );
}
