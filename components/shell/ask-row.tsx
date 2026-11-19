import type { ReactNode } from "react"

export function AskRow({
  title,
  detail,
  children,
}: {
  title: ReactNode
  detail?: string
  children: ReactNode
}) {
  return (
    <li className="flex items-center gap-2 rounded-card bg-card px-4 py-3.5 shadow-card">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        {detail && <div className="truncate text-[13px] text-muted-foreground">{detail}</div>}
      </div>
      {children}
    </li>
  )
}
