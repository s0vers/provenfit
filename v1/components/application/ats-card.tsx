"use client"

import { useEffect, useRef } from "react"
import { CheckIcon, SparklesIcon, XIcon } from "lucide-react"

import type { Revise } from "@/components/application/use-application-task"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { WarningChips, type WarningItem } from "@/components/warning-chips"
import { inWork, needsImprove } from "@/lib/ats-keywords"
import type { Application } from "@/lib/domain"

const ATS_BANDS = [
  { min: 80, label: "Strong", variant: "default" },
  { min: 65, label: "Good", variant: "secondary" },
  { min: 50, label: "Fair", variant: "outline" },
  { min: 0, label: "Weak", variant: "destructive" },
] as const

const byImportance = <T extends { importance: "must" | "nice" }>(items: T[]) =>
  [...items].sort(
    (a, b) => Number(a.importance === "nice") - Number(b.importance === "nice")
  )

/** How well the resume reads to an applicant tracker: the score, the keywords it lacks, and the format checks. */
export function AtsCard({
  className,
  application,
  warnings,
  profileBuiltAt,
  score,
  revise,
  busy,
  scoring,
  improving,
}: {
  className?: string
  application: Application
  warnings: WarningItem[]
  profileBuiltAt: string
  score: () => void
  revise: Revise
  busy: boolean
  scoring: boolean
  improving: boolean
}) {
  const autoScored = useRef(false)
  const ats = application.ats

  useEffect(() => {
    // A report from before the profile last changed says what the profile lacks, so it scores again. The ref
    // keeps a dev-mode double mount from scoring twice.
    // A running task may change the resume, and a score taken now would read the one it replaces.
    if (busy || (ats && ats.scoredAt >= profileBuiltAt) || autoScored.current)
      return
    autoScored.current = true
    void score()
  })

  const workable = byImportance(ats?.missing.filter((m) => m.inProfile) ?? [])
  const gaps = byImportance(ats?.missing.filter((m) => !m.inProfile) ?? [])
  const listedOnly =
    ats?.matched.filter(
      (m) => m.importance === "must" && m.sections && !inWork(m.sections)
    ) ?? []
  const band = ats && ATS_BANDS.find((b) => ats.score >= b.min)
  const workIn = () => revise({ improve: true })

  return (
    <Card size="sm" className={className}>
      <CardHeader>
        <CardTitle>ATS match</CardTitle>
        <CardAction>
          <Button size="xs" variant="outline" onClick={score} disabled={busy}>
            {scoring && <Spinner data-icon="inline-start" />}
            {ats ? "Rescore" : "Score"}
          </Button>
        </CardAction>
      </CardHeader>
      {warnings.length > 0 && (
        <CardContent>
          <WarningChips
            warnings={warnings}
            retry={{ "ats-missing": score }}
            busy={busy}
          />
        </CardContent>
      )}
      {ats && (
        <CardContent className="flex flex-col gap-4 text-sm">
          <p className="flex items-baseline gap-2">
            <span className="font-mono text-4xl leading-none font-semibold tabular-nums">
              {ats.score}
            </span>
            <span className="font-mono text-muted-foreground tabular-nums">
              /100
            </span>
            {band && <Badge variant={band.variant}>{band.label}</Badge>}
          </p>
          {needsImprove(ats) && (
            <Button
              variant="signal"
              size="sm"
              className="h-auto min-h-8 w-full py-1.5 whitespace-normal"
              disabled={busy}
              onClick={workIn}
            >
              {improving ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <SparklesIcon data-icon="inline-start" />
              )}
              {improving
                ? "Improving…"
                : `Reach ${ats.ceiling}: add ${workable.length} ${workable.length === 1 ? "keyword" : "keywords"}`}
            </Button>
          )}
          {listedOnly.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="font-medium">
                Must-haves only in your skills or summary
              </p>
              <div className="flex flex-wrap gap-1.5">
                {listedOnly.map((m) => (
                  <Badge
                    key={m.term}
                    variant="outline"
                    className={m.work ? undefined : "text-muted-foreground"}
                    title={m.quote && `Posting: “${m.quote}”`}
                  >
                    {m.term}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          {workable.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="font-medium">In your profile, not on this resume</p>
              <div className="flex flex-wrap gap-1.5">
                {workable.map((m) => (
                  <Badge
                    key={m.term}
                    variant="outline"
                    title={m.quote && `Posting: “${m.quote}”`}
                  >
                    {m.term}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          {gaps.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="font-medium">Not in your profile</p>
              <ul className="flex flex-col gap-2">
                {gaps.map((m) => (
                  <li key={m.term} className="flex flex-col gap-0.5">
                    <span className="flex items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className="text-muted-foreground"
                      >
                        {m.term}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {m.importance === "must" ? "must-have" : "nice-to-have"}
                      </span>
                    </span>
                    {m.quote && (
                      <span className="text-xs text-pretty text-muted-foreground">
                        Posting: &ldquo;{m.quote}&rdquo;
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {ats.matched.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="font-medium">Matched</p>
              <div className="flex flex-wrap gap-1.5">
                {ats.matched.map((m) => (
                  <Badge
                    key={m.term}
                    variant="secondary"
                    className="text-muted-foreground"
                    title={m.quote && `Posting: “${m.quote}”`}
                  >
                    {m.term}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          <ul className="flex flex-col gap-2">
            {ats.checks.map((c) => (
              <li key={c.id} className="flex gap-2">
                {c.ok ? (
                  <CheckIcon
                    className="mt-0.5 size-4 shrink-0 text-signal-ink"
                    aria-label="Passed"
                  />
                ) : (
                  <XIcon
                    className="mt-0.5 size-4 shrink-0 text-destructive"
                    aria-label="Failed"
                  />
                )}
                <span className="flex flex-col">
                  <span>{c.label}</span>
                  {!c.ok && (
                    <span className="text-xs text-pretty text-muted-foreground">
                      {c.detail}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  )
}
