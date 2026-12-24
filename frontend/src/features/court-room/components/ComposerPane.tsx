import type { ReactNode } from "react";
import { Icon } from "@/shared/components/Icon";
import type { IconName } from "@/shared/lib/iconPaths";

/** One of the advocate's two boxes: Human advocate or AI advocate. */
export function ComposerPane({
  title,
  icon,
  help,
  children,
}: {
  title: string;
  icon: IconName;
  /** How the box works, shown on hovering (or focusing) the ? beside the title. */
  help: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-2 rounded-large border border-outline-variant bg-surface-container-low p-3"
    >
      <h4 className="flex items-center gap-2 text-title-small text-on-surface">
        <Icon name={icon} className="size-5 text-on-surface-variant" />
        {title}
        <span
          role="img"
          tabIndex={0}
          aria-label={`About ${title}: ${help}`}
          title={help}
          className="inline-flex cursor-help rounded-full text-on-surface-variant focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name="help" className="size-4.5" />
        </span>
      </h4>
      {children}
    </section>
  );
}

/** A small text button (Prompt, Passages) under the AI advocate's box. */
