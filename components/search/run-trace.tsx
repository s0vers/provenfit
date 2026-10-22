"use client"

import { useEffect, useState } from "react"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { Purpose } from "@/lib/llm-types"

type TraceRow = {
  purpose: string
  provider: string
  model: string
  calls: number
  failed: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  webSearches: number
  latencyMs: number
  costUsd: number | null
}

// Keyed by every Purpose, so a new model step cannot ship without a label.
const purposeLabels: Record<Purpose, string> = {
  "extract-profile": "Resume to profile",
  "extract-facts": "Document to facts",
  "find-conflicts": "Conflict check",
  "extract-posting": "Pasted posting",
  chat: "Chat",
  "web-search-jobs": "Web search",
  rerank: "Rerank",
  "extract-requirements": "Requirements",
  "extract-ats-keywords": "ATS keywords",
  judge: "Review",
  write: "Write",
  "check-claims": "Claim check",
  revise: "Revise",
  "edit-resume": "Resume edit",
}

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
const usd = (n: number) => `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`
const allInput = (r: TraceRow) =>
  r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens

/** Every model call the run made, grouped by step: what it cost in tokens, dollars, and time, and what failed. */
export function RunTrace({
  runId,
  refreshKey,
}: {
  runId: string
  refreshKey: string
}) {
  const [rows, setRows] = useState<TraceRow[] | null>(null)

  useEffect(() => {
    let live = true
    fetch(`/api/runs/${runId}/trace`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: TraceRow[]) => live && setRows(data))
      .catch(() => live && setRows([]))
    return () => {
      live = false
    }
  }, [runId, refreshKey])

  if (!rows?.length) return null
  const totals = rows.reduce(
    (t, r) => ({
      calls: t.calls + r.calls,
      failed: t.failed + r.failed,
      inputTokens: t.inputTokens + allInput(r),
      outputTokens: t.outputTokens + r.outputTokens,
      latencyMs: t.latencyMs + r.latencyMs,
      costUsd: t.costUsd + (r.costUsd ?? 0),
    }),
    {
      calls: 0,
      failed: 0,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: 0,
      costUsd: 0,
    }
  )
  const unpriced = rows.some((r) => r.costUsd === null)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Run trace</CardTitle>
        <CardDescription>
          Every model call this run made, at list price. Input includes cached
          tokens, which cost the cache rate.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Step</TableHead>
              <TableHead>Model</TableHead>
              <TableHead className="text-right">Calls</TableHead>
              <TableHead className="text-right">Tokens in / out</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead className="text-right">Time</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={`${r.purpose}-${r.model}`}>
                <TableCell>
                  {purposeLabels[r.purpose as Purpose] ?? r.purpose}
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {r.model}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {r.calls}
                  {r.failed > 0 && (
                    <span className="text-muted-foreground">
                      {" "}
                      ({r.failed} failed)
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums">
                  {k(allInput(r))} / {k(r.outputTokens)}
                  {r.cacheReadTokens > 0 && (
                    <span className="text-muted-foreground">
                      {" "}
                      ({k(r.cacheReadTokens)} cached)
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums">
                  {r.costUsd === null ? (
                    <span className="text-muted-foreground">unpriced</span>
                  ) : (
                    usd(r.costUsd)
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {(r.latencyMs / 1000).toFixed(1)}s
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={2}>Total</TableCell>
              <TableCell className="text-right tabular-nums">
                {totals.calls}
              </TableCell>
              <TableCell className="text-right font-mono text-xs tabular-nums">
                {k(totals.inputTokens)} / {k(totals.outputTokens)}
              </TableCell>
              <TableCell className="text-right font-mono text-xs tabular-nums">
                {unpriced && "≥ "}
                {usd(totals.costUsd)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {(totals.latencyMs / 1000).toFixed(1)}s
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </CardContent>
    </Card>
  )
}
