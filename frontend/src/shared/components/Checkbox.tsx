import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: string;
  supportingText?: ReactNode;
};

/**
 * M3 checkbox: the native input (keyboard and screen readers for free) with a 48 px target.
 * The target is drawn by `touch-target` over the input, so it must be a label: a plain span
 * there takes the click and the box never ticks.
 */
export function Checkbox({ label, supportingText, className, ...props }: CheckboxProps) {
  const id = useId();
  const supportId = useId();
  return (
    <div className={cn("flex items-start gap-1", className)}>
      <label
        htmlFor={id}
        className="state-layer touch-target flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full"
      >
        <input
          id={id}
          type="checkbox"
          aria-describedby={supportingText ? supportId : undefined}
          className="size-4.5 accent-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
          {...props}
        />
      </label>
      <span className="flex flex-col pt-3">
        <label htmlFor={id} className="text-body-large">
          {label}
        </label>
        {supportingText ? (
          <span id={supportId} className="text-body-small text-on-surface-variant">
            {supportingText}
          </span>
        ) : null}
      </span>
    </div>
  );
}
