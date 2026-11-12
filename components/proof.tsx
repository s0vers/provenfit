import type { Status } from "@/lib/jobs/requirement"

// The only place a status gets its colour: evergreen is proven, amber is open, grey is missing.
const segment: Record<Status, string> = {
  proven: "bg-proof",
  open: "bg-open",
  missing: "bg-[#d5dbd7]",
}
const tag: Record<Status, string> = {
  proven: "bg-proof-wash text-proof",
  open: "bg-open-wash text-open-ink",
  missing: "bg-sunk text-muted",
}

const count = (proof: Status[]) => proof.filter((status) => status === "proven").length

/** One segment per requirement. It replaces a bare score: how much of a job is proven shows at a glance. */
export function ProofStrip({ proof, large }: { proof: Status[]; large?: boolean }) {
  return (
    <span
      role="img"
      aria-label={`${count(proof)} of ${proof.length} requirements proven`}
      className="flex flex-none gap-0.5"
    >
      {proof.map((status, index) => (
        <span
          key={index}
          className={`${segment[status]} ${large ? "h-2 w-7.5 rounded" : "h-1.5 w-5.5 rounded-sm"}`}
        />
      ))}
    </span>
  )
}

export function StatusTag({ status }: { status: Status }) {
  return (
    <span
      className={`${tag[status]} inline-block min-w-16 rounded-full px-2.5 py-0.5 text-center text-xs font-medium`}
    >
      {status}
    </span>
  )
}

/** "4 of 5", coloured by whether everything is proven. */
export function ProofCount({ proof }: { proof: Status[] }) {
  const all = count(proof) === proof.length
  return (
    <span
      className={`${all ? tag.proven : tag.open} rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums`}
    >
      {count(proof)} of {proof.length}
    </span>
  )
}
