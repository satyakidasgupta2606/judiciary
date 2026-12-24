import type { CSSProperties } from "react";

const INK = "fill-[#2b2118]";

/**
 * The AI's speaker in a hearing: an illustrated figure in counsel's robes and bands, drawn in the
 * app's colours so it can never be taken for the advocate. Its mouth opens with the loudness of
 * the voice (`level`, 0–1), it blinks, and it nods gently while speaking. Never a likeness of
 * anyone: the advocate's photo is shown only beside it, as a badge.
 */
export function AiAvatar({ level, isSpeaking }: { level: number; isSpeaking: boolean }) {
  const style = { "--level": level.toFixed(2) } as CSSProperties;
  return (
    <svg
      viewBox="28 18 144 182"
      role="img"
      aria-label="Animated AI speaker"
      style={style}
      className="size-full"
    >
      {/* A soft light behind the figure. */}
      <circle cx="100" cy="96" r="70" className="fill-inverse-on-surface/10" />

      {/* Robes: black gown with a light edge, white bands. */}
      <path
        d="M38 200 C42 156 66 138 100 138 C134 138 158 156 162 200 Z"
        className="fill-[#1c1b1f] stroke-inverse-on-surface/40"
        strokeWidth="2"
      />
      <path d="M88 146 L100 160 L112 146 L108 176 L100 180 L92 176 Z" className="fill-white" />
      <path d="M100 160 L100 180" className="stroke-[#c9c5ca]" strokeWidth="1.5" />

      {/* The head nods while it speaks. */}
      <g
        className={
          isSpeaking
            ? "origin-[100px_128px] animate-[ai-nod_2.6s_ease-in-out_infinite] motion-reduce:animate-none"
            : undefined
        }
      >
        <rect x="88" y="112" width="24" height="30" rx="8" className="fill-primary-container" />
        <ellipse cx="100" cy="78" rx="44" ry="50" className="fill-primary-container" />
        {/* Hair: a simple cap, not anyone's. */}
        <path
          d="M56 74 C56 38 80 26 100 26 C124 26 146 40 144 74 C136 56 118 50 100 50 C80 50 64 58 56 74 Z"
          className={INK}
        />
        {/* Eyes blink every few seconds. */}
        <g className="origin-[100px_80px] animate-[ai-blink_4.2s_infinite] motion-reduce:animate-none">
          <ellipse cx="82" cy="80" rx="5" ry="6" className={INK} />
          <ellipse cx="118" cy="80" rx="5" ry="6" className={INK} />
        </g>
        <path
          d="M74 68 Q82 64 90 68 M110 68 Q118 64 126 68"
          className="stroke-[#2b2118]"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
        />
        {/* The mouth: open as wide as the voice is loud. */}
        <ellipse
          cx="100"
          cy="104"
          rx="11"
          ry="7"
          className={`origin-[100px_104px] scale-y-[calc(0.12+var(--level)*1.1)] transition-transform duration-75 motion-reduce:transition-none ${INK}`}
        />
      </g>
    </svg>
  );
}
