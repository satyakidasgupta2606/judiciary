import type { ReactNode } from "react";

type SectionHeaderProps = { title: string; supportingText?: ReactNode; actions?: ReactNode; level?: 2 | 3 };

export function SectionHeader({ title, supportingText, actions, level = 2 }: SectionHeaderProps) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <Heading className={level === 2 ? "text-title-large" : "text-title-medium"}>{title}</Heading>
        {supportingText ? (
          <p className="mt-1 text-body-medium text-on-surface-variant">{supportingText}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
