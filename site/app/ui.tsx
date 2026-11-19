import Link from "next/link"

import { CopyButton } from "./copy-button"
import { repoUrl } from "./site"

export const link =
  "underline decoration-line underline-offset-4 transition-[text-decoration-color] duration-150 hover:decoration-current"

export const h2 =
  "text-3xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-[2.5rem]"

export const pane = "bg-pane rounded-pane shadow-raised"

export const card = "bg-pane rounded-card shadow-card"

export const term = "text-sm font-medium text-muted"

const button =
  "inline-flex h-12 items-center rounded-full px-6 font-medium transition-transform duration-150 active:scale-[0.97]"
export const primaryButton = `${button} bg-proof text-white`
export const secondaryButton = `${button} bg-sunk`

export const code = "rounded-md bg-sunk px-1.5 py-px font-mono text-[0.875em]"

export function Rich({ text }: { text: string }) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
    part.startsWith("**") ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : part.startsWith("`") ? (
      <code key={i} className={code}>
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  )
}

export function Snippet({ lines, title = "Terminal" }: { lines: string[]; title?: string }) {
  return (
    <div className="overflow-hidden rounded-card bg-code text-code-ink shadow-card">
      <div className="flex items-center justify-between border-b border-code-ink/10 pl-4">
        <p className="font-mono text-xs text-code-ink/70">{title}</p>
        <CopyButton text={lines.join("\n")} />
      </div>
      <pre className="overflow-x-auto px-4 py-4 font-mono text-[0.8125rem] leading-relaxed">
        <code>
          {lines.map((line) => (
            <span key={line} className={`block ${line.startsWith("#") ? "text-code-ink/60" : ""}`}>
              {!line.startsWith("#") && <span className="text-code-ink/40 select-none">$ </span>}
              {line}
            </span>
          ))}
        </code>
      </pre>
    </div>
  )
}

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        d="M4.94 8.07 10.01 13.14 8.97 14.18 10.59 15.8 9.74 16.65 8.12 15.04 7.07 16.08 2 11.01Z"
        className="fill-logo"
      />
      <path
        d="M19.28 4.76 22 7.48 10.24 19.24 7.51 16.52 8.12 15.92 9.74 17.54 11.47 15.8 9.85 14.18Z"
        fill="currentColor"
      />
    </svg>
  )
}

export function PageLink({ href, ...props }: React.ComponentProps<"a"> & { href: string }) {
  return href.includes("#") ? <a href={href} {...props} /> : <Link href={href} {...props} />
}

const navLink =
  "flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-2 transition-colors duration-150 hover:bg-sunk sm:px-3.5"

export function SiteHeader({ page }: { page: "home" | "guide" }) {
  const home = page === "home" ? "" : "/"
  const nav = [
    { href: `${home}#how`, label: "How it works" },
    { href: page === "home" ? "#guide" : "/guide", label: "How to use" },
    { href: `${home}#install`, label: "Install" },
    { href: `${home}#faq`, label: "FAQ" },
  ]
  return (
    <>
      <a
        href="#main"
        className="sr-only z-30 rounded-full bg-proof px-4 py-2 font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-20 px-2.5 pt-2.5">
        <div
          className={`${pane} mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:h-16 sm:px-4`}
        >
          <PageLink
            href={page === "home" ? "#top" : "/"}
            className="flex min-h-11 shrink-0 items-center gap-2 px-1.5 text-lg font-semibold tracking-tight"
          >
            <Mark className="size-6" />
            <span className="max-sm:sr-only">Provenfit</span>
          </PageLink>
          <nav
            aria-label="Site"
            className="flex min-w-0 [scrollbar-width:none] items-center overflow-x-auto text-sm font-medium sm:text-[0.9375rem]"
          >
            {nav.map((item) => (
              <PageLink
                key={item.href}
                href={item.href}
                aria-current={item.href === "/guide" ? "page" : undefined}
                className={`${navLink} aria-[current=page]:bg-sunk`}
              >
                {item.label}
              </PageLink>
            ))}
            <a href={repoUrl} className={navLink}>
              GitHub
            </a>
          </nav>
        </div>
      </header>
    </>
  )
}

export function SiteFooter() {
  return (
    <footer className="mx-auto mt-24 flex max-w-6xl flex-col gap-3 px-4 py-8 text-[0.9375rem] text-muted sm:mt-32 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <p className="flex items-center gap-2.5">
        <Mark className="size-4 text-ink" />
        Free and open source under the MIT license.
      </p>
      <a href={repoUrl} className={link}>
        github.com/s0vers/provenfit
      </a>
    </footer>
  )
}
