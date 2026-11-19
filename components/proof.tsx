import { Badge } from "@/components/ui/badge"
import type { Status } from "@/lib/jobs/requirement"
import { cn } from "@/lib/utils"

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

export function ProofStrip({
  proof,
  large,
  small,
}: {
  proof: Status[]
  large?: boolean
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

export function ProofCount({ proof }: { proof: Status[] }) {
  const all = count(proof) === proof.length
  return (
    <Badge className={cn(all ? tag.proven : tag.open, "tabular-nums")}>
      {count(proof)} of {proof.length}
    </Badge>
  )
}
