"use client"

import { useMemo, useState } from "react"
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PencilLineIcon,
} from "lucide-react"

import { useApplicationTask } from "@/components/application/use-application-task"
import { AtsCard } from "@/components/application/ats-card"
import { ResumeEditCard } from "@/components/application/resume-edit-card"
import { ClaimCheckCard } from "@/components/application/claim-check-card"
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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { TaskProgress } from "@/components/task-progress"
import { WarningChips, warningList } from "@/components/warning-chips"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import type { Application, Chunk } from "@/lib/domain"
import { formatDate } from "@/lib/format"
import type { TaskKind } from "@/lib/tasks"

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
  const byId = useMemo(() => new Map(chunks.map((c) => [c.id, c])), [chunks])
  const {
    application,
    setApplication,
    live,
    task,
    busy,
    doing,
    score,
    check,
    review,
    revise,
  } = useApplicationTask(initial, initialLive)
  const [draft, setDraft] = useState<{
    greeting: string
    paragraphs: string[]
    closing: string
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  // Built from saved state, so a reload never lands on the link a pre-edit draft was served under.
  const resumeVersion = `${application.resumeVersions?.length ?? 0}-${application.resumeVersions?.at(-1)?.editedAt ?? ""}`
  const { coverLetter, keywordsCovered } = application.docs
  const warnings = warningList(application.warnings)
  const warned = (code: string) => warnings.filter((w) => w.code === code)

  function startEditing() {
    setDraft({
      greeting: coverLetter.greeting,
      paragraphs: coverLetter.paragraphs.map((p) => p.text),
      closing: coverLetter.closing,
    })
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
