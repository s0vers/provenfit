import ReactMarkdown from "react-markdown"

/**
 * The agent's words. Models write lists, emphasis and links as markdown, so it is drawn as such; shown raw, a
 * reply is littered with asterisks. Only the plain structures are styled, since a reply is a few sentences.
 */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 text-[15px] leading-relaxed wrap-break-word">
      <ReactMarkdown
        components={{
          a: ({ children: label, href }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="rounded-sm underline underline-offset-3 outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              {label}
            </a>
          ),
          ul: ({ children: items }) => (
            <ul className="flex list-disc flex-col gap-1 pl-5">{items}</ul>
          ),
          ol: ({ children: items }) => (
            <ol className="flex list-decimal flex-col gap-1 pl-5 tabular-nums">{items}</ol>
          ),
          h1: ({ children: text }) => <p className="font-semibold">{text}</p>,
          h2: ({ children: text }) => <p className="font-semibold">{text}</p>,
          h3: ({ children: text }) => <p className="font-semibold">{text}</p>,
          strong: ({ children: text }) => <strong className="font-semibold">{text}</strong>,
          code: ({ children: text }) => (
            <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[13px]">{text}</code>
          ),
          pre: ({ children: block }) => (
            <pre className="overflow-x-auto rounded-xl bg-muted p-3 text-[13px] [&_code]:bg-transparent [&_code]:p-0">
              {block}
            </pre>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
