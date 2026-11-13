import { Badge } from "@/components/ui/badge"
import type { Status } from "@/lib/jobs/requirement"
import { cn } from "@/lib/utils"

// The only place a status gets its colour: evergreen is proven, amber is open, grey is missing.
const segment: Record<Status, string> = {
  proven: "bg-proof",
  open: "bg-open",
  missing: "bg-muted-foreground/30",
}
const tag: Record<Status, string> = {
  proven: "bg-proof-wash text-proof",
  open: "bg-open-wash text-open-ink",
  missing: "bg-secondary text-muted-foreground",
}

const count = (proof: Status[]) => proof.filter((status) => status === "proven").length

/** One segment per requirement. It replaces a bare score: how much of a job is proven shows at a glance. */
export function ProofStrip({
  proof,
  large,
  small,
}: {
  proof: Status[]
  large?: boolean
  /** For a narrow column, where the strip shares a line with text. */
  small?: boolean
}) {
  return (
    <span
      role="img"
      aria-label={`${count(proof)} of ${proof.length} requirements proven`}
      className="flex flex-none gap-0.5"
    >
      {proof.map((status, index) => (
        <span
          key={index}
          className={cn(
            segment[status],
            large
              ? "h-2 w-7.5 rounded"
              : small
                ? "h-1.5 w-3.5 rounded-sm"
                : "h-1.5 w-5.5 rounded-sm",
          )}
        />
      ))}
    </span>
  )
}

export function StatusTag({ status }: { status: Status }) {
  return <Badge className={cn(tag[status], "min-w-16 capitalize")}>{status}</Badge>
}

/** "4 of 5", coloured by whether everything is proven. */
export function ProofCount({ proof }: { proof: Status[] }) {
  const all = count(proof) === proof.length
  return (
    <Badge className={cn(all ? tag.proven : tag.open, "tabular-nums")}>
      {count(proof)} of {proof.length}
    </Badge>
  )
}
