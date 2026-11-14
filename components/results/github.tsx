import { Badge } from "@/components/ui/badge"
import type { z } from "zod"

import type { importGithubResult } from "@/lib/skills/results"

import { AddLinks } from "./add-link"
import { LeftOutList } from "./left-out"

/** What an import from GitHub saved, one repository at a time. */
export function ImportGithubCard({ result }: { result: z.infer<typeof importGithubResult> }) {
  const { username, repos } = result
  const added = repos.reduce((sum, repo) => sum + repo.added, 0)
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1.5 shadow-card">
      <header className="flex items-center gap-2.5 pb-1.5">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">github.com/{username}</h3>
        <span className="text-[13px] text-muted-foreground">
          {repos.length ? `${added} ${added === 1 ? "fact" : "facts"} saved` : "Nothing to save"}
        </span>
        <Badge variant="secondary">GitHub</Badge>
      </header>
      {repos.map((repo) => (
        <div key={repo.fullName} className="border-t border-border py-2.5">
          <a
            href={repo.url}
            target="_blank"
            rel="noreferrer"
            className="rounded text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {repo.fullName}
          </a>
          {repo.duplicate ? (
            <p className="text-[13px] text-muted-foreground">Already saved</p>
          ) : (
            repo.facts.map((fact) => (
              <p key={fact} className="text-[13px] text-muted-foreground">
                {fact}
              </p>
            ))
          )}
          <LeftOutList leftOut={repo.leftOut} />
        </div>
      ))}
      {result.failed.length > 0 && (
        <p className="border-t border-border py-2.5 text-[13px] text-open-ink">
          Not read this time, so ask again for these: {result.failed.join(", ")}
        </p>
      )}
      <AddLinks links={result.links} />
    </section>
  )
}
