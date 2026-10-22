export function PageHeader({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-3">
        <h1 className="font-display text-[length:calc(var(--display-scale)*2.75rem)] text-balance">
          <span className="display-mark">{title}</span>
        </h1>
        <p className="max-w-2xl text-sm text-pretty text-muted-foreground">
          {description}
        </p>
      </div>
      {children && <div className="flex shrink-0 gap-2">{children}</div>}
    </div>
  )
}
