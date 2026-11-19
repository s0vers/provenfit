import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { Rail, type Destination } from "./rail"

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
  title: ReactNode
  subtitle?: ReactNode
  detail?: ReactNode
  actions?: ReactNode
  aside?: ReactNode
  fill?: boolean
  wide?: boolean
  bleed?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex h-dvh gap-2.5 p-2.5 text-sm">
      <Rail current={current} />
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

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="px-0.5 text-[13px] font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}
