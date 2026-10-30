"use client"

import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { useRouter } from "next/navigation"
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PencilLineIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SparklesIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react"

import { ApplicationStatusSelect } from "@/components/application-status"
import { ChunkChip } from "@/components/chunk-chip"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { TaskProgress } from "@/components/task-progress"
import { WarningChips, warningList } from "@/components/warning-chips"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { useTask } from "@/hooks/use-task"
import { inWork, needsImprove } from "@/lib/ats-keywords"
import type { Application, Chunk } from "@/lib/domain"
import { formatDate } from "@/lib/format"
import type { TaskKind } from "@/lib/tasks"

type Warning = { code: string; message: string }

function ClaimCheckCard({
  application,
  warnings,
  run,
  busy,
  checking,
}: {
  application: Application
  warnings: Warning[]
  run: () => void
  busy: boolean
  checking: boolean
}) {
  const check = application.claimCheck
  const stale = Boolean(
    check && application.editedAt && application.editedAt > check.checkedAt
  )

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {check && !check.unsupported.length && !stale ? (
            <ShieldCheckIcon className="size-4 text-signal-ink" />
          ) : (
            <ShieldAlertIcon className="size-4 text-muted-foreground" />
          )}
          Claim check
        </CardTitle>
        <CardDescription>
          {!check
            ? warnings.length
              ? null
              : "Not checked yet."
            : stale
              ? "You edited the letter after the last check."
              : check.unsupported.length
                ? `${check.unsupported.length} ${check.unsupported.length === 1 ? "problem" : "problems"} to fix.`
                : `Every sentence matches your resume${check.revisedFrom ? `, after fixing ${check.revisedFrom} ${check.revisedFrom === 1 ? "problem" : "problems"} in the first draft` : ""}.`}
        </CardDescription>
        <CardAction>
          <Button size="xs" variant="outline" onClick={run} disabled={busy}>
            {checking && <Spinner data-icon="inline-start" />}
            {check ? "Recheck" : "Check"}
          </Button>
        </CardAction>
      </CardHeader>
      {warnings.length > 0 && (
        <CardContent>
          <WarningChips
            warnings={warnings}
            retry={{ "claims-unchecked": run }}
            busy={busy}
          />
        </CardContent>
      )}
      {check && check.unsupported.length > 0 && (
        <CardContent>
          <ul className="flex flex-col gap-3">
            {check.unsupported.map((c, i) => (
              <li
                key={i}
                className="flex flex-col gap-1 border-l-2 border-destructive/60 pl-3 text-sm"
              >
                <span className="font-mono text-[0.7rem] text-muted-foreground">
                  {c.location}
                </span>
                <span className="text-pretty">&ldquo;{c.claim}&rdquo;</span>
                <span className="text-xs text-muted-foreground">
                  {c.reason}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  )
}

const RESUME_SUGGESTIONS = [
  "Lead with what this posting asks for most",
  "Tighten the summary to two sentences",
  "Open the summary with my most relevant experience",
  "Make the bullets more concrete with my numbers",
]

/** An instruction of your own, `{ improve: true }` for the one-click ATS pass, or `null` to undo. Resolves true once it saved a change. */
type Revise = (edit: string | { improve: true } | null) => Promise<boolean>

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

function AtsCard({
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
  warnings: Warning[]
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

  const total = ats ? ats.matched.length + ats.missing.length : 0
  const workable = byImportance(ats?.missing.filter((m) => m.inProfile) ?? [])
  const gaps = byImportance(ats?.missing.filter((m) => !m.inProfile) ?? [])
  // Reports from before sections were recorded say nothing about where a keyword sits.
  const sectioned = ats?.matched.some((m) => m.sections) ?? false
  const musts = ats
    ? [...ats.matched, ...ats.missing].filter((m) => m.importance === "must")
        .length
    : 0
  const mustsInWork =
    ats?.matched.filter(
      (m) => m.importance === "must" && m.sections && inWork(m.sections)
    ) ?? []
  const listedOnly =
    ats?.matched.filter(
      (m) => m.importance === "must" && m.sections && !inWork(m.sections)
    ) ?? []
  const band = ats && ATS_BANDS.find((b) => ats.score >= b.min)
  const worstGap = [...gaps].sort(
    (a, b) => (b.points ?? 0) - (a.points ?? 0)
  )[0]
  const workIn = () => revise({ improve: true })

  return (
    <Card size="sm" className={className}>
      <CardHeader>
        <CardTitle>ATS match</CardTitle>
        <CardDescription>
          {ats
            ? `${ats.matched.length} of ${total} posting keywords matched${sectioned && musts ? ` · ${mustsInWork.length} of ${musts} must-haves in your experience` : ""}`
            : scoring
              ? "Scoring…"
              : "Not scored yet."}
        </CardDescription>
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
          <div className="flex flex-col gap-1.5">
            <p className="flex items-baseline gap-2">
              <span className="font-mono text-4xl leading-none font-semibold tabular-nums">
                {ats.score}
              </span>
              <span className="font-mono text-muted-foreground tabular-nums">
                /100
              </span>
              {band && <Badge variant={band.variant}>{band.label}</Badge>}
            </p>
            {ats.ceiling !== undefined && (
              <p className="text-pretty text-muted-foreground">
                {ats.ceiling > ats.score
                  ? `You can reach ${ats.ceiling} with what your profile already shows.`
                  : "This is the best your profile supports for this posting."}
                {worstGap?.points && worstGap.importance === "must"
                  ? ` The biggest drag is ${worstGap.term}, a must-have you don't have (${Math.round(worstGap.points)} points).`
                  : ""}
              </p>
            )}
          </div>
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
                : `Add ${workable.length} ${workable.length === 1 ? "keyword" : "keywords"} from your profile`}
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
                  <span className="text-xs text-pretty text-muted-foreground">
                    {c.detail}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  )
}

function ResumeEdit({
  version,
}: {
  version: NonNullable<Application["resumeVersions"]>[number]
}) {
  return (
    <li className="flex flex-col gap-1.5">
      <p className="self-end rounded-lg bg-muted px-3 py-1.5 text-pretty">
        {version.instruction}
      </p>
      {version.note && (
        <p className="border-l-2 border-signal-ink/60 pl-3 text-pretty text-muted-foreground">
          {version.note}
        </p>
      )}
    </li>
  )
}

const noSubscription = () => () => {}

function readDraft(key: string) {
  try {
    return localStorage.getItem(key) ?? ""
  } catch {
    return ""
  }
}

function writeDraft(key: string, text: string) {
  try {
    if (text) localStorage.setItem(key, text)
    else localStorage.removeItem(key)
  } catch {}
}

function ResumeEditCard({
  application,
  revise,
  busy,
  revising,
}: {
  application: Application
  revise: Revise
  busy: boolean
  revising: boolean
}) {
  const draftKey = `provenfit:resume-instruction:${application.id}`
  // A reload must not cost an instruction you have typed but not sent. The server renders no draft and the
  // browser then reads it, so the box and its button agree after hydration.
  const saved = useSyncExternalStore(
    noSubscription,
    () => readDraft(draftKey),
    () => ""
  )
  const [typed, setTyped] = useState<string | null>(null)
  const instruction = typed ?? saved
  const versions = application.resumeVersions ?? []
  const last = versions.at(-1)
  const earlier = versions.slice(0, -1)

  function setInstruction(next: string) {
    setTyped(next)
    writeDraft(draftKey, next)
  }

  async function send(method: "POST" | "DELETE") {
    if (method === "DELETE") return void (await revise(null))
    // Cleared before the request, so an edit that finishes after you leave is not offered again on return.
    writeDraft(draftKey, "")
    if (await revise(instruction)) setInstruction("")
    else writeDraft(draftKey, instruction)
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SparklesIcon className="size-4 text-muted-foreground" />
          Ask AI to change it
        </CardTitle>
        {last && (
          <CardAction>
            <Button
              size="xs"
              variant="outline"
              onClick={() => send("DELETE")}
              disabled={busy}
              title={`Undo “${last.instruction}”`}
            >
              <Undo2Icon data-icon="inline-start" />
              Undo
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {earlier.length > 0 && (
          <Collapsible className="group/history">
            <CollapsibleTrigger className="flex w-full items-center gap-2 text-left text-sm text-muted-foreground">
              <ChevronDownIcon className="size-4 -rotate-90 transition-transform duration-150 group-data-open/history:rotate-0" />
              {earlier.length} earlier {earlier.length === 1 ? "edit" : "edits"}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ol className="flex flex-col gap-3 pt-3 text-sm">
                {earlier.map((v) => (
                  <ResumeEdit key={v.editedAt} version={v} />
                ))}
              </ol>
            </CollapsibleContent>
          </Collapsible>
        )}
        {last && (
          <ol className="text-sm">
            <ResumeEdit version={last} />
          </ol>
        )}
        <Textarea
          aria-label="What to change"
          rows={3}
          placeholder="Emphasize accessibility"
          value={instruction}
          disabled={busy}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault()
              if (instruction.trim().length >= 3) void send("POST")
            }
          }}
        />
        <div className="flex flex-wrap gap-1.5">
          {RESUME_SUGGESTIONS.map((s) => (
            <Button
              key={s}
              size="xs"
              variant="secondary"
              className="h-auto max-w-full py-1 text-left whitespace-normal"
              disabled={busy}
              onClick={() => setInstruction(s)}
            >
              {s}
            </Button>
          ))}
        </div>
        <div className="flex items-center justify-end gap-2">
          <Kbd className="hidden md:inline-flex">Ctrl ↵</Kbd>
          <Button
            size="sm"
            variant="signal"
            onClick={() => send("POST")}
            disabled={busy || instruction.trim().length < 3}
          >
            {revising && <Spinner data-icon="inline-start" />}
            Revise resume
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

const failures: Partial<Record<TaskKind, string>> = {
  revise: "Could not revise the resume",
  undo: "Could not undo the edit",
  ats: "Could not score the resume",
  check: "Could not check the claims",
  score: "Could not review the fit",
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/**
 * Plain text for forms and plain-text email, and HTML with real paragraphs, so a paste into Gmail or Docs keeps
 * the spacing. The sign-off and the name sit on separate lines with no gap, as on the PDF.
 */
async function copyLetter(
  letter: Application["docs"]["coverLetter"],
  name: string
) {
  const blocks = [
    letter.greeting,
    ...letter.paragraphs.map((p) => p.text),
    `${letter.closing}\n${name}`,
  ]
  const text = blocks.join("\n\n")
  const html = blocks
    .map((b) => `<p>${escapeHtml(b).replace(/\n/g, "<br>")}</p>`)
    .join("")
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      }),
    ])
  } catch {
    await navigator.clipboard.writeText(text)
  }
}

export function ApplicationView({
  application: initial,
  chunks,
  profileBuiltAt,
  name,
  live: initialLive,
  resume,
}: {
  application: Application
  chunks: Chunk[]
  profileBuiltAt: string
  /** The writer leaves the name out of the sign-off, because the PDF prints it on its own line. */
  name: string
  /** The task running on this application when the page rendered, which the page follows. */
  live: { id: string; kind: TaskKind } | null
  /** The tailored resume as page text, rendered on the server. */
  resume: React.ReactNode
}) {
  const router = useRouter()
  const byId = useMemo(() => new Map(chunks.map((c) => [c.id, c])), [chunks])
  const [application, setApplication] = useState(initial)
  const [draft, setDraft] = useState<{
    greeting: string
    paragraphs: string[]
    closing: string
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  // Improve, Undo, the score and the claim check share one task per application. kind is null for a task
  // another tab started, which this page follows without knowing what it is.
  const [live, setLive] = useState<{
    id: string
    kind: TaskKind | null
  } | null>(initialLive)
  const task = useTask(live?.id)
  const [starting, setStarting] = useState(false)
  const busy = starting || task.status === "running"
  const doing = busy ? live?.kind : null
  const settle = useRef<((saved: boolean) => void) | null>(null)
  const noted = useRef<string | null>(null)
  // Built from saved state, so a reload never lands on the link a pre-edit draft was served under.
  const resumeVersion = `${application.resumeVersions?.length ?? 0}-${application.resumeVersions?.at(-1)?.editedAt ?? ""}`
  const { coverLetter, keywordsCovered } = application.docs
  const warnings = warningList(application.warnings)
  const warned = (code: string) => warnings.filter((w) => w.code === code)

  // A task that ends, whichever tab started it, brings the application as it saved it.
  const ended = useEffectEvent(() => {
    const result = task.result as { changed?: boolean; note?: string } | null
    // The ref keeps React's development double-mount from raising the note twice.
    if (result?.changed === false && result.note && noted.current !== live?.id)
      toast.add({ title: result.note, type: "error" })
    noted.current = live?.id ?? null
    settle.current?.(task.status === "done" && result?.changed !== false)
    settle.current = null
    return task.status === "done"
  })
  const over = task.status !== "running" && task.status !== "idle"
  useEffect(() => {
    if (!over || !ended()) return
    const controller = new AbortController()
    fetch(`/api/applications/${application.id}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json() as Promise<Application>
      })
      .then(
        (saved) => {
          setApplication(saved)
          // The resume preview is rendered on the server, so it comes again with the page.
          router.refresh()
        },
        () => {
          if (!controller.signal.aborted)
            toast.add({ title: "Reload to see the change", type: "error" })
        }
      )
    return () => controller.abort()
  }, [over, live?.id, application.id, router])

  /** Starts a task on this application, or follows the one already running: the server answers 409 with its id. */
  async function start(kind: TaskKind, path: string, init: RequestInit) {
    setStarting(true)
    try {
      const response = await fetch(
        `/api/applications/${application.id}/${path}`,
        init
      )
      const data = await response.json().catch(() => ({}))
      if (typeof data.taskId !== "string")
        throw new Error(data.error ?? `HTTP ${response.status}`)
      setLive({ id: data.taskId, kind: response.status === 202 ? kind : null })
      return response.status === 202
    } catch (error) {
      toast.add({
        title: failures[kind],
        description: (error as Error).message,
        type: "error",
      })
      return false
    } finally {
      setStarting(false)
    }
  }

  function startEditing() {
    setDraft({
      greeting: coverLetter.greeting,
      paragraphs: coverLetter.paragraphs.map((p) => p.text),
      closing: coverLetter.closing,
    })
  }

  const score = () => void start("ats", "ats", { method: "POST" })
  const check = () => void start("check", "check", { method: "POST" })
  const review = () => void start("score", "score", { method: "POST" })
  const revise: Revise = async (edit) => {
    const started =
      edit === null
        ? await start("undo", "revise", { method: "DELETE" })
        : await start("revise", "revise", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              typeof edit === "string" ? { instruction: edit } : edit
            ),
          })
    if (!started) return false
    return new Promise<boolean>((resolve) => (settle.current = resolve))
  }

  async function save() {
    if (!draft || saving) return
    setSaving(true)
    try {
      const response = await fetch(`/api/applications/${application.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          coverLetter: {
            ...draft,
            paragraphs: draft.paragraphs.filter((p) => p.trim()),
          },
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setApplication(data)
      setDraft(null)
      toast.add({ title: "Letter saved", type: "success" })
    } catch (error) {
      toast.add({
        title: "Could not save the letter",
        description: (error as Error).message,
        type: "error",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Tabs defaultValue="letter" className="gap-6">
      {live && <TaskProgress task={task} />}
      <WarningChips
        warnings={warnings.filter(
          (w) => w.code !== "claims-unchecked" && w.code !== "ats-missing"
        )}
        retry={{ "score-missing": review }}
        busy={busy}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="letter">Cover letter</TabsTrigger>
          <TabsTrigger value="resume">Tailored resume</TabsTrigger>
        </TabsList>
        <ApplicationStatusSelect
          id={application.id}
          initial={application.status ?? "draft"}
        />
      </div>
      <TabsContent value="letter">
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="min-w-0 lg:col-span-2">
            <CardHeader>
              <CardTitle>Cover letter</CardTitle>
              {!draft && application.editedAt && (
                <CardDescription>
                  Edited {formatDate(application.editedAt)}
                </CardDescription>
              )}
              {!draft && (
                <CardAction className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      try {
                        await copyLetter(coverLetter, name)
                        setCopied(true)
                        setTimeout(() => setCopied(false), 2000)
                      } catch (error) {
                        toast.add({
                          title: "Could not copy the letter",
                          description: (error as Error).message,
                          type: "error",
                        })
                      }
                    }}
                  >
                    {copied ? (
                      <CheckIcon data-icon="inline-start" />
                    ) : (
                      <CopyIcon data-icon="inline-start" />
                    )}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={startEditing}>
                    <PencilLineIcon data-icon="inline-start" />
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    nativeButton={false}
                    render={
                      <a
                        href={`/api/applications/${application.id}/cover-letter.pdf?download&v=${application.editedAt ?? ""}`}
                      />
                    }
                  >
                    <DownloadIcon data-icon="inline-start" />
                    PDF
                  </Button>
                </CardAction>
              )}
            </CardHeader>
            {draft ? (
              <>
                <CardContent className="pb-20">
                  <FieldGroup
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        e.preventDefault()
                        void save()
                      }
                    }}
                  >
                    <Field>
                      <FieldLabel htmlFor="greeting">Greeting</FieldLabel>
                      <Input
                        id="greeting"
                        value={draft.greeting}
                        onChange={(e) =>
                          setDraft({ ...draft, greeting: e.target.value })
                        }
                      />
                    </Field>
                    {draft.paragraphs.map((text, i) => (
                      <Field key={i}>
                        <FieldLabel htmlFor={`paragraph-${i}`}>
                          Paragraph {i + 1}
                        </FieldLabel>
                        <Textarea
                          id={`paragraph-${i}`}
                          rows={5}
                          value={text}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              paragraphs: draft.paragraphs.map((p, k) =>
                                k === i ? e.target.value : p
                              ),
                            })
                          }
                        />
                      </Field>
                    ))}
                    <Field>
                      <FieldLabel htmlFor="closing">Sign-off</FieldLabel>
                      <Input
                        id="closing"
                        value={draft.closing}
                        onChange={(e) =>
                          setDraft({ ...draft, closing: e.target.value })
                        }
                      />
                    </Field>
                  </FieldGroup>
                </CardContent>
                <div className="fixed inset-x-4 bottom-4 z-20 mx-auto flex max-w-xl items-center justify-between gap-3 rounded-xl border border-signal-ink/40 bg-background/95 py-2.5 pr-2.5 pl-4 shadow-[0_8px_24px_-8px_oklch(0_0_0/0.25)] backdrop-blur">
                  <p className="flex min-w-0 items-center gap-2 text-sm">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full bg-signal-ink"
                    />
                    <span className="truncate">Editing the letter</span>
                    <Kbd className="hidden md:inline-flex">Ctrl ↵</Kbd>
                  </p>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="ghost"
                      size="lg"
                      onClick={() => setDraft(null)}
                      disabled={saving}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="signal"
                      size="lg"
                      onClick={save}
                      disabled={saving}
                    >
                      {saving && <Spinner data-icon="inline-start" />}
                      Save letter
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <CardContent className="flex flex-col gap-5 text-sm leading-relaxed">
                <p>{coverLetter.greeting}</p>
                {coverLetter.paragraphs.map((p, i) => (
                  <div key={i} className="flex flex-col gap-2">
                    <p className="text-pretty">{p.text}</p>
                    {p.citations.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {p.citations.map((id) => (
                          <ChunkChip key={id} id={id} chunks={byId} />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <p>
                  {coverLetter.closing}
                  <br />
                  {name}
                </p>
              </CardContent>
            )}
          </Card>
          <div className="flex min-w-0 flex-col gap-6">
            <ClaimCheckCard
              application={application}
              warnings={warned("claims-unchecked")}
              run={check}
              busy={busy}
              checking={doing === "check"}
            />
            <Card size="sm">
              <CardHeader>
                <CardTitle>Posting keywords addressed</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-1.5">
                {keywordsCovered.map((k) => (
                  <Badge key={k} variant="secondary">
                    {k}
                  </Badge>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      </TabsContent>
      <TabsContent value="resume">
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="min-w-0 lg:col-span-2">
            <CardHeader>
              <CardTitle>Tailored resume</CardTitle>
              <CardAction>
                <Button
                  size="sm"
                  variant="outline"
                  nativeButton={false}
                  render={
                    <a
                      href={`/api/applications/${application.id}/resume.pdf?v=${resumeVersion}`}
                      target="_blank"
                      rel="noreferrer"
                    />
                  }
                >
                  <ExternalLinkIcon data-icon="inline-start" />
                  Open PDF
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>{resume}</CardContent>
          </Card>
          {/* On a phone the score and Improve come before the resume, so the column dissolves into the grid. */}
          <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
            <AtsCard
              className="-order-1 lg:order-none"
              application={application}
              warnings={warned("ats-missing")}
              profileBuiltAt={profileBuiltAt}
              score={score}
              revise={revise}
              busy={busy}
              scoring={doing === "ats"}
              improving={doing === "revise"}
            />
            <ResumeEditCard
              application={application}
              revise={revise}
              busy={busy}
              revising={doing === "revise"}
            />
            <ClaimCheckCard
              application={application}
              warnings={warned("claims-unchecked")}
              run={check}
              busy={busy}
              checking={doing === "check"}
            />
          </div>
        </div>
      </TabsContent>
    </Tabs>
  )
}
