import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { Rail, type Destination } from "./rail"

/**
 * The frame every screen shares: the rail, then one pane with a title bar. `aside` is a second pane beside it,
 * which only the conversation uses. `fill` hands the pane's whole body to the page, for the conversation's own
 * scrolling; otherwise the body scrolls and holds a centred column.
 */
export function Page({
  current,
  title,
  subtitle,
  detail,
  actions,
  aside,
  fill,
  wide,
  bleed,
  children,
}: {
  current: Destination
  /** The page's name, or a field holding it, as a chat's name is. */
  title: ReactNode
  /** A line under the title, such as where a job is. */
  subtitle?: ReactNode
  /** A count or a state beside the title. */
  detail?: ReactNode
  actions?: ReactNode
  aside?: ReactNode
  fill?: boolean
  wide?: boolean
  /** Drawn the pane's full width above the centred column, for what a column is too narrow for. */
  bleed?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex h-dvh gap-2.5 p-2.5 text-sm">
      <Rail current={current} />
      {/* Clipped to its corners: a scroll bar or a pinned composer at an edge would otherwise square them off. */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-pane bg-card shadow-raised">
        <header className="flex h-17 flex-none items-center gap-3 border-b px-7">
          {subtitle ? (
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
              <p className="truncate text-[13px] text-muted-foreground">{subtitle}</p>
            </div>
          ) : (
            <h1 className="min-w-0 text-lg font-semibold tracking-tight">{title}</h1>
          )}
          {detail && (
            <span className="text-[13px] text-muted-foreground tabular-nums">{detail}</span>
          )}
          {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
        </header>
        {fill ? (
          children
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-7">
            {bleed && <div className="mb-6">{bleed}</div>}
            <div className={cn("mx-auto flex flex-col gap-6", wide ? "max-w-160" : "max-w-140")}>
              {children}
            </div>
          </div>
        )}
      </main>
      {aside}
    </div>
  )
}

/** A titled group of cards or rows inside a page. */
export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="px-0.5 text-[13px] font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}
