import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

type LeftOut = { text: string; missing: string[] }

/**
 * Statements an import did not save because they name something their source does not. They are shown so the
 * user knows what was dropped and why, and can add one on the Profile page if it is true.
 */
export function LeftOutList({ leftOut }: { leftOut: LeftOut[] }) {
  if (!leftOut.length) return null
  return (
    <Collapsible className="border-t">
      <CollapsibleTrigger className="w-full rounded-md py-2.5 text-left text-[13px] font-medium text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-panel-open:text-foreground">
        {leftOut.length} left out, not in the source
      </CollapsibleTrigger>
      <CollapsibleContent>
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
      </CollapsibleContent>
    </Collapsible>
  )
}
