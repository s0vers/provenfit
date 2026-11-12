type LeftOut = { text: string; missing: string[] }

/**
 * Statements an import did not save because they name something their source does not. They are shown so the
 * user knows what was dropped and why, and can add one on the Profile page if it is true.
 */
export function LeftOutList({ leftOut }: { leftOut: LeftOut[] }) {
  if (!leftOut.length) return null
  return (
    <details className="group border-t border-line">
      <summary className="cursor-pointer list-none py-2.5 text-[13px] font-medium text-muted outline-none group-open:text-ink hover:text-ink">
        {leftOut.length} left out, not in the source
      </summary>
      <ul className="flex flex-col pb-1">
        {leftOut.map((one) => (
          <li key={one.text} className="border-t border-line py-2.5 text-sm">
            <p className="text-muted line-through decoration-line">{one.text}</p>
            <p className="mt-0.5 text-[13px] text-muted">Not found: {one.missing.join(", ")}</p>
          </li>
        ))}
      </ul>
    </details>
  )
}
