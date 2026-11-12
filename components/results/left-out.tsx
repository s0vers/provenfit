type LeftOut = { text: string; missing: string[] }

/**
 * Statements an import did not save because they name something their source does not. They are shown so the
 * user knows what was dropped and why, and can add one on the Profile page if it is true.
 */
export function LeftOutList({ leftOut }: { leftOut: LeftOut[] }) {
  if (!leftOut.length) return null
  return (
    <details className="group border-t border-border">
      <summary className="cursor-pointer list-none py-2.5 text-[13px] font-medium text-muted-foreground outline-none group-open:text-foreground hover:text-foreground">
        {leftOut.length} left out, not in the source
      </summary>
      <ul className="flex flex-col pb-1">
        {leftOut.map((one) => (
          <li key={one.text} className="border-t border-border py-2.5 text-sm">
            <p className="text-muted-foreground line-through decoration-muted-foreground/40">
              {one.text}
            </p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Not found: {one.missing.join(", ")}
            </p>
          </li>
        ))}
      </ul>
    </details>
  )
}
