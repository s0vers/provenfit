import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

export function AskRow({
  title,
  detail,
  framed = true,
  children,
}: {
  title: ReactNode
  detail?: string
  framed?: boolean
  children: ReactNode
}) {
  return (
    <li
      className={cn(
        "flex items-center gap-2",
        framed && "rounded-card bg-card px-4 py-3.5 shadow-card",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        {detail && <div className="truncate text-[13px] text-muted-foreground">{detail}</div>}
      </div>
      {children}
    </li>
  )
}
