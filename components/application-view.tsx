"use client"

import { useMemo } from "react"
import { ExternalLinkIcon } from "lucide-react"

import { useApplicationTask } from "@/components/application/use-application-task"
import { AtsCard } from "@/components/application/ats-card"
import { ResumeEditCard } from "@/components/application/resume-edit-card"
import { useLetterDraft } from "@/components/application/use-letter-draft"
import { LetterCard } from "@/components/application/letter-card"
import { ClaimCheckCard } from "@/components/application/claim-check-card"
import { ApplicationStatusSelect } from "@/components/application-status"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { TaskProgress } from "@/components/task-progress"
import { WarningChips, warningList } from "@/components/warning-chips"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { Application, Chunk } from "@/lib/domain"
import type { TaskKind } from "@/lib/tasks"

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
  const letter = useLetterDraft(application, setApplication)
  // Built from saved state, so a reload never lands on the link a pre-edit draft was served under.
  const resumeVersion = `${application.resumeVersions?.length ?? 0}-${application.resumeVersions?.at(-1)?.editedAt ?? ""}`
  const { keywordsCovered } = application.docs
  const warnings = warningList(application.warnings)
  const warned = (code: string) => warnings.filter((w) => w.code === code)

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
          <LetterCard
            application={application}
            chunks={byId}
            name={name}
            letter={letter}
          />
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
