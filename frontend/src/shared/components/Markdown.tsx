import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

/** Renders model output as markdown. Single newlines are kept (court-order headings rely on
 *  them). Raw HTML in the text is NOT rendered. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-legal min-w-0 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          a: ({ href, children: linkText }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {linkText}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
