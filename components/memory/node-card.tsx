import { FactRow } from "@/components/profile/forms"
import { Badge } from "@/components/ui/badge"
import type { MapNodeResult } from "@/lib/skills/results"
import { cn } from "@/lib/utils"

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/**
 * One node of the profile map, opened: its other spellings, its facts, which can be reworded or removed as on
 * Profile, the nodes it shares facts with and what it proves. The same card opens in place on Memory and
 * shows in the conversation.
 */
export function NodeCard({ result, framed = true }: { result: MapNodeResult; framed?: boolean }) {
  const { name, spellings, facts, connections, proof } = result
  const others = spellings.filter((spelling) => spelling.toLowerCase() !== name.toLowerCase())
  return (
    <section
      aria-label={name}
      className={cn("flex flex-col gap-3", framed && "rounded-card bg-card p-5 shadow-card")}
    >
      {framed && <h3 className="text-sm font-medium">{name}</h3>}
      {(others.length > 0 || proof.requirements > 0) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          {others.length > 0 && (
            <span className="text-muted-foreground">Also {others.join(", ")}</span>
          )}
          {proof.requirements > 0 && (
            <span className="text-proof tabular-nums">
              Proves {plural(proof.requirements, "requirement", "requirements")} across{" "}
              {plural(proof.jobs, "job", "jobs")}
            </span>
          )}
        </div>
      )}
      <ul className="-mx-5 border-y">
        {facts.map((fact) => (
          <FactRow key={fact.id} id={fact.id} text={fact.text} />
        ))}
      </ul>
      {connections.length > 0 && (
        <ul aria-label="Connected to" className="flex flex-wrap gap-1.5">
          {connections.map((connection) => (
            <li key={connection.key}>
              <Badge variant="secondary">
                {connection.name}
                <span className="text-muted-foreground tabular-nums">{connection.facts}</span>
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
