import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";

type SliderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  /** Explanation in a tooltip on the (?) button: on hover, keyboard focus or tap. */
  help?: string;
  /** A caution shown under the slider with a warning icon. */
  warning?: ReactNode;
};

/**
 * M3 slider (native range input in the primary colour): the label with an optional (?)
 * tooltip, the current value small above the handle, the range's ends below, then a caution.
 * The tooltip opens on hover, on keyboard focus and on tap (touch has no hover); Esc or
 * moving away closes it. Screen readers get the help text as the slider's description.
 */
export function Slider({ label, value, min, max, step = 1, onChange, help, warning }: SliderProps) {
  const id = useId();
  const helpId = useId();
  const warningId = useId();
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const fill = max > min ? (Math.min(Math.max(value, min), max) - min) / (max - min) : 0;
  const describedBy = [help ? helpId : null, warning ? warningId : null].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-1">
        <label htmlFor={id} className="text-body-large text-on-surface">
          {label}
        </label>
        {help ? (
          <span
            className="relative inline-flex"
            onMouseEnter={() => setIsHelpOpen(true)}
            onMouseLeave={() => setIsHelpOpen(false)}
          >
            <IconButton
              icon="help"
              label={`About ${label}`}
              title={undefined} // the tooltip below replaces the browser's own
              aria-describedby={helpId}
              onFocus={() => setIsHelpOpen(true)}
              onBlur={() => setIsHelpOpen(false)}
              onClick={() => setIsHelpOpen(true)} // a tap also fires mouseenter, so never toggle shut here
              onKeyDown={(event) => {
                if (event.key === "Escape") setIsHelpOpen(false);
              }}
            />
            <span
              id={helpId}
              role="tooltip"
              hidden={!isHelpOpen}
              className="absolute top-full left-1/2 z-app-bar mt-1 w-64 -translate-x-1/2 rounded-extra-small bg-inverse-surface px-2 py-1 text-body-small text-inverse-on-surface shadow-elevation-2"
            >
              {help}
            </span>
          </span>
        ) : null}
      </div>
      {/* The value rides just above the handle, small, as in the Streamlit app. Its position is a
          runtime value, so it goes in through a CSS variable (standards §3.9.8); 1rem is the
          handle's width, so the label stays centred over it at both ends. */}
      <div className="relative pt-5" style={{ "--fill": fill } as CSSProperties}>
        <output
          htmlFor={id}
          className="absolute top-0 left-[calc(var(--fill)*100%+(0.5-var(--fill))*1rem)] -translate-x-1/2 text-body-medium font-medium whitespace-nowrap text-primary tabular-nums"
        >
          {value.toLocaleString()}
        </output>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-describedby={describedBy || undefined}
          onChange={(event) => onChange(Number(event.target.value))}
          className="h-6 w-full accent-primary"
        />
      </div>
      <div aria-hidden="true" className="flex justify-between text-label-small text-on-surface-variant">
        <span>{min.toLocaleString()}</span>
        <span>{max.toLocaleString()}</span>
      </div>
      {warning ? (
        <p id={warningId} className="mt-1 flex items-start gap-1 text-body-small text-warning">
          <Icon name="warning" className="mt-0.5 size-4 shrink-0" />
          <span>{warning}</span>
        </p>
      ) : null}
    </div>
  );
}
