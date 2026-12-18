import type { ReactNode } from "react";
import { Icon } from "./Icon";

type PromptFootnoteProps = {
  /** What this page asks the AI to do, e.g. "Ask the assistant". */
  title?: string;
  children: ReactNode;
};

/** A collapsed footnote at the foot of a page that calls an AI model: how its prompt is put
 *  together. Native <details>, closed by default. */
export function PromptFootnote({ title = "How the AI's prompt is built", children }: PromptFootnoteProps) {
  return (
    <details className="group border-t border-outline-variant pt-2 text-body-small text-on-surface-variant">
      <summary className="state-layer inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-small px-2 text-label-large focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        <Icon name="info" className="size-4" />
        {title}
        <Icon
          name="keyboardArrowDown"
          className="size-4 transition-transform duration-200 ease-standard group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="flex max-w-4xl flex-col gap-2 px-2 pt-1 pb-2 [&_li]:ml-5 [&_ol]:flex [&_ol]:list-decimal [&_ol]:flex-col [&_ol]:gap-1 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1">
        {children}
      </div>
    </details>
  );
}
