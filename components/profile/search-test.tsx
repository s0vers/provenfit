"use client"

import { useRef, useState } from "react"
import { SearchIcon } from "lucide-react"

import { Suggestion } from "@/components/ai-elements/suggestion"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { Chunk, RetrievalHit } from "@/lib/domain"

type Mode = "hybrid" | "dense" | "lexical"
type Result = {
  hits: RetrievalHit[]
  embedMs: number
  searchMs: number
  query: string
}

const modes: { value: Mode; label: string }[] = [
  { value: "hybrid", label: "Both" },
  { value: "dense", label: "Meaning" },
  { value: "lexical", label: "Keywords" },
]

const examples = [
  "real-time messaging",
  "leading a team",
  "Next.js internationalization",
  "Kubernetes in production",
]

/**
 * The search the job reviewer runs for each requirement, run by hand: type what a recruiter would ask and
 * see which facts come back, in what order, and whether meaning or exact words found them.
 */
export function SearchTest({ facts }: { facts: Chunk[] }) {
  const [query, setQuery] = useState("")
  const [mode, setMode] = useState<Mode>("hybrid")
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const byId = new Map(facts.map((c) => [c.id, c]))
  const inflight = useRef<AbortController | null>(null)

  async function search(q: string, m: Mode = mode) {
    if (q.trim().length < 2) return
    inflight.current?.abort()
    const controller = new AbortController()
    inflight.current = controller
    setQuery(q)
    setPending(true)
    setError(null)
    try {
      const response = await fetch("/api/retrieve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q, mode: m }),
        signal: controller.signal,
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setResult({ ...data, query: q })
    } catch (e) {
      if (controller.signal.aborted) return
      setError((e as Error).message)
    } finally {
      if (inflight.current === controller) setPending(false)
    }
  }

  const best = result?.hits[0]?.fused ?? 1

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form
        className="flex flex-col gap-2.5 border-b p-3"
        onSubmit={(e) => {
          e.preventDefault()
          void search(query)
        }}
      >
        <InputGroup className="h-10 rounded-xl bg-background">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="What would a recruiter ask?"
            aria-label="Search your facts"
            className="text-base md:text-sm"
            autoComplete="off"
            spellCheck={false}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              type="submit"
              variant="default"
              size="sm"
              disabled={pending || query.trim().length < 2}
            >
              {pending ? <Spinner /> : "Search"}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        <ToggleGroup
          variant="outline"
          size="sm"
          spacing={1}
          value={[mode]}
          onValueChange={(value) => {
            const next = (value[0] as Mode | undefined) ?? mode
            setMode(next)
            if (result) void search(result.query, next)
          }}
          aria-label="Search by"
        >
          {modes.map((m) => (
            <ToggleGroupItem key={m.value} value={m.value} className="flex-1">
              {m.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </form>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!result && !error && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-pretty text-muted-foreground">
              Every job requirement runs this search before Provenfit judges
              fit. Try what a posting asks for and see which of your facts
              answer it.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {examples.map((e) => (
                <Suggestion
                  key={e}
                  suggestion={e}
                  onClick={(s) => void search(s)}
                  className="h-auto py-1"
                />
              ))}
            </div>
          </div>
        )}
        {result && (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-muted-foreground tabular-nums">
              {result.hits.length} facts for “{result.query}” ·{" "}
              {result.embedMs + result.searchMs} ms
            </p>
            {result.hits.length === 0 && (
              <p className="text-sm text-pretty text-muted-foreground">
                Nothing matches. When a posting asks for this, Provenfit will
                mark it missing.
              </p>
            )}
            <ol className="flex flex-col gap-2">
              {result.hits.map((hit, i) => {
                const fact = byId.get(hit.chunkId)
                return (
                  <li
                    key={hit.chunkId}
                    className="flex flex-col gap-1.5 rounded-lg border bg-card p-2.5 text-sm"
                  >
                    <p className="flex items-baseline gap-2">
                      <span className="font-mono text-xs text-muted-foreground tabular-nums">
                        {i + 1}
                      </span>
                      <span className="min-w-0 font-medium text-pretty">
                        {fact?.title ?? hit.chunkId}
                      </span>
                    </p>
                    {fact && (
                      <p className="line-clamp-2 text-xs text-pretty whitespace-pre-line text-muted-foreground">
                        {fact.text}
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-signal-ink"
                          style={{
                            width: `${Math.max(4, (hit.fused / best) * 100)}%`,
                          }}
                        />
                      </span>
                      <span className="shrink-0 text-[0.7rem] text-muted-foreground tabular-nums">
                        {[
                          hit.denseRank && `meaning #${hit.denseRank}`,
                          hit.lexicalRank && `keywords #${hit.lexicalRank}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ol>
          </div>
        )}
      </div>
    </div>
  )
}
