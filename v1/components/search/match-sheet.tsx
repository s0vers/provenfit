"use client"

import { useEffect, useEffectEvent, useState } from "react"
import Link from "next/link"
import { ExternalLinkIcon, FileTextIcon, PenLineIcon } from "lucide-react"

import { ChunkChip } from "@/components/chunk-chip"
import { FitGauge } from "@/components/fit-gauge"
import { SourceCredit } from "@/components/source-credit"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { TaskProgress } from "@/components/task-progress"
import { WarningChips, warningList } from "@/components/warning-chips"
import { useTask } from "@/hooks/use-task"
import {
  jobVerdictLabels,
  jobVerdicts,
  sourceInfo,
  sourceLink,
  type Chunk,
  type JobMark,
  type JobPosting,
  type JobVerdict,
  type Judgement,
  type PostingCheck,
} from "@/lib/domain"
import { linkHref } from "@/lib/links"
import type { RunState } from "@/lib/run-state"
import { cn } from "@/lib/utils"

const statusVariant: Record<
  Judgement["requirements"][number]["status"],
  "default" | "secondary" | "outline"
> = {
  met: "default",
  partial: "secondary",
  missing: "outline",
}

export function MatchSheet({
  job,
  state,
  chunks,
  onClose,
  onMark,
  onWritten,
}: {
  job: JobPosting | null
  state: RunState
  chunks: Map<string, Chunk>
  onClose: () => void
  onMark: (jobId: string, verdict: JobVerdict | null, note?: string) => void
  onWritten: (jobId: string, applicationId: string) => void
}) {
  // The sheet stays mounted while closed, so a write started here is followed to its end.
  const [written, setWritten] = useState<{
    jobId: string
    taskId: string
  } | null>(null)
  const task = useTask(written?.taskId)
  const [starting, setStarting] = useState(false)
  const writing = starting || task.status === "running"
  const [expanded, setExpanded] = useState(false)
  const judgement = job ? state.judged[job.id] : undefined
  const rank = job ? state.ranked.find((r) => r.jobId === job.id) : undefined
  const applicationId = job ? state.applications[job.id] : undefined
  // A run can be days old, so each posting is checked again when opened, before you click through or write.
  const [checks, setChecks] = useState<Record<string, PostingCheck>>({})
  const jobId = job?.id
  const closed = jobId ? checks[jobId]?.status === "closed" : false
  const postingHref = job ? linkHref(job.url) : null
  useEffect(() => {
    if (!jobId || checks[jobId]) return
    void fetch("/api/postings/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<PostingCheck>) : null))
      .then((check) => check && setChecks((c) => ({ ...c, [jobId]: check })))
  }, [jobId, checks])

  const finished = useEffectEvent(() => {
    const applicationId = (task.result as { applicationId?: string } | null)
      ?.applicationId
    if (!written || !applicationId) return
    onWritten(written.jobId, applicationId)
    toast.add({ title: "Application written", type: "success" })
  })
  useEffect(() => {
    if (task.status === "done") finished()
  }, [task.status])

  /** Starts a write task, or follows the one already writing this posting: the server answers 409 with its id. */
  async function write() {
    if (!job || !state.runId) return
    setStarting(true)
    try {
      const response = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId: state.runId, jobId: job.id }),
      })
      const data = await response.json().catch(() => ({}))
      // A running search answers 409 too, with its own task and a reason.
      if (data.error || typeof data.taskId !== "string")
        throw new Error(data.error ?? `HTTP ${response.status}`)
      setWritten({ jobId: job.id, taskId: data.taskId })
    } catch (error) {
      toast.add({
        title: "Could not write the application",
        description: (error as Error).message,
        type: "error",
      })
    } finally {
      setStarting(false)
    }
  }

  return (
    <Sheet
      open={!!job}
      onOpenChange={(open) => {
        if (open) return
        setExpanded(false)
        onClose()
      }}
    >
      <SheetContent className="w-full gap-0 sm:max-w-xl">
        {job && (
          <>
            <SheetHeader className="flex-row items-start justify-between gap-6 pr-12">
              <div className="flex min-w-0 flex-col gap-1.5">
                <SheetTitle className="text-xl leading-tight font-semibold tracking-tight">
                  {job.title}
                </SheetTitle>
                <SheetDescription>
                  {job.company} · {job.location}
                  {job.salary && ` · ${job.salary}`}
                </SheetDescription>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  Listed on{" "}
                  {sourceInfo[job.source].creditEach ? (
                    <SourceCredit job={job} />
                  ) : (
                    <a
                      href={sourceLink(job)}
                      target="_blank"
                      rel="noreferrer"
                      className="underline decoration-border underline-offset-2 hover:decoration-foreground"
                    >
                      {sourceInfo[job.source].label}
                    </a>
                  )}
                  {job.remote && " · remote"}
                </span>
              </div>
              {judgement && (
                <FitGauge
                  judgement={judgement}
                  threshold={state.criteria?.minScore}
                  size="lg"
                />
              )}
            </SheetHeader>
            <VerdictControls
              key={job.id}
              mark={state.verdicts[job.id]}
              onMark={(verdict, note) => onMark(job.id, verdict, note)}
            />
            <ScrollArea className="min-h-0 flex-1">
              <div className="flex flex-col gap-6 px-6 pb-6">
                {judgement ? (
                  <section className="flex flex-col gap-3">
                    <p className="text-sm text-pretty">{judgement.summary}</p>
                    <WarningChips warnings={warningList(judgement.warnings)} />
                    <ul className="flex flex-col gap-3">
                      {judgement.requirements.map((r, i) => (
                        <li
                          key={i}
                          className={cn(
                            "rise flex flex-col gap-1.5 border-l-2 py-1 pl-3",
                            r.status === "met"
                              ? "border-signal-ink"
                              : r.status === "partial"
                                ? "border-foreground/30"
                                : "border-border"
                          )}
                          style={{ "--i": i } as React.CSSProperties}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <span className="text-sm font-medium">
                              {r.requirement}
                            </span>
                            <Badge variant={statusVariant[r.status]}>
                              {r.status}
                            </Badge>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {r.note}
                          </span>
                          {r.evidence.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {r.evidence.map((id) => (
                                <ChunkChip key={id} id={id} chunks={chunks} />
                              ))}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                    {judgement.perRequirement &&
                      judgement.perRequirement.length > 0 && (
                        <Collapsible className="rounded-lg bg-muted/50 p-3 text-sm">
                          <CollapsibleTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="xs"
                                className="-ml-1.5 text-muted-foreground"
                              />
                            }
                          >
                            {judgement.perRequirement.length} requirement
                            searches
                          </CollapsibleTrigger>
                          <CollapsibleContent>
                            <ul className="mt-3 flex flex-col gap-2">
                              {judgement.perRequirement.map((r) => (
                                <li
                                  key={r.requirement}
                                  className="flex flex-col gap-1"
                                >
                                  <span className="text-xs">
                                    <Badge variant="outline" className="mr-1.5">
                                      {r.importance}
                                    </Badge>
                                    {r.requirement}
                                  </span>
                                  <div className="flex flex-wrap gap-1">
                                    {r.hits.map((hit) => (
                                      <ChunkChip
                                        key={hit.chunkId}
                                        id={hit.chunkId}
                                        chunks={chunks}
                                      />
                                    ))}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </CollapsibleContent>
                        </Collapsible>
                      )}
                    <p className="text-xs text-muted-foreground">
                      Reviewed by{" "}
                      {judgement.provider ? `${judgement.provider} ` : ""}
                      <span className="font-mono">
                        {judgement.model}
                      </span> from {judgement.retrieved.length} retrieved
                      chunks.
                    </p>
                  </section>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {state.failures[job.id] ?? "Ranked by retrieval only"}
                  </p>
                )}
                {rank?.rerank !== undefined && (
                  <p className="text-xs text-muted-foreground">
                    First-pass rerank:{" "}
                    <span className="font-mono text-foreground">
                      {rank.rerank}/10
                    </span>
                    {rank.rerankReason && `. ${rank.rerankReason}`}
                  </p>
                )}
                <Separator />
                <section className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Posting</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setExpanded((e) => !e)}
                    >
                      {expanded ? "Show less" : "Show full text"}
                    </Button>
                  </div>
                  <p
                    className={cn(
                      "text-sm whitespace-pre-line text-muted-foreground",
                      !expanded && "line-clamp-6"
                    )}
                  >
                    {job.description}
                  </p>
                </section>
              </div>
            </ScrollArea>
            {written?.jobId === job.id && (
              <div className="px-6 pb-3">
                <TaskProgress task={task} />
              </div>
            )}
            <SheetFooter className="border-t sm:flex-row sm:items-center sm:justify-end">
              {closed && (
                <p className="text-sm text-muted-foreground sm:mr-auto">
                  This posting has closed.
                </p>
              )}
              {postingHref && (
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={
                    <a href={postingHref} target="_blank" rel="noreferrer" />
                  }
                >
                  <ExternalLinkIcon data-icon="inline-start" />
                  Open posting
                </Button>
              )}
              {applicationId ? (
                <Button
                  nativeButton={false}
                  render={<Link href={`/applications/${applicationId}`} />}
                >
                  <FileTextIcon data-icon="inline-start" />
                  View application
                </Button>
              ) : (
                <Button
                  variant="signal"
                  size="lg"
                  onClick={write}
                  disabled={
                    writing ||
                    closed ||
                    !state.runId ||
                    state.status === "running"
                  }
                >
                  {writing && written?.jobId === job.id ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <PenLineIcon data-icon="inline-start" />
                  )}
                  {writing && written?.jobId === job.id
                    ? "Writing"
                    : "Write application"}
                </Button>
              )}
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

function VerdictControls({
  mark,
  onMark,
}: {
  mark: JobMark | undefined
  onMark: (verdict: JobVerdict | null, note?: string) => void
}) {
  const [note, setNote] = useState(mark?.note ?? "")
  const saveNote = () => {
    if (mark?.verdict === "unfit" && note.trim() !== mark.note)
      onMark("unfit", note.trim())
  }
  return (
    <div className="flex flex-col gap-2 px-6 pb-4">
      <ToggleGroup
        variant="outline"
        size="sm"
        aria-label="Mark this job"
        value={mark ? [mark.verdict] : []}
        onValueChange={([verdict]) =>
          onMark(
            (verdict as JobVerdict | undefined) ?? null,
            verdict === "unfit" ? note.trim() : ""
          )
        }
      >
        {jobVerdicts.map((v) => (
          <ToggleGroupItem key={v} value={v} className="pointer-coarse:h-11">
            {jobVerdictLabels[v]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {mark?.verdict === "unfit" && (
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={saveNote}
          onKeyDown={(e) => e.key === "Enter" && saveNote()}
          placeholder="Why not?"
          aria-label="Why it is not a fit"
          maxLength={200}
          autoComplete="off"
        />
      )}
    </div>
  )
}
