"use client"

import { useState } from "react"
import {
  ChevronDownIcon,
  ExternalLinkIcon,
  SlidersHorizontalIcon,
} from "lucide-react"

import { FactMenu, ReviewQueue } from "@/components/profile/fact-actions"
import { FactText } from "@/components/profile/facts-list"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import type { Chunk, ChunkKind } from "@/lib/domain"
import { projectParts, statusLabels } from "@/lib/format"
import { linkHref } from "@/lib/links"
import { factId } from "@/lib/rag/chunk"
import { cn } from "@/lib/utils"
import type { KnowledgeBaseView } from "@/lib/views"

type Actions = { onChanged: () => void; onDiscuss: (fact: Chunk) => void }

/** Kinds shown in "Context Provenfit uses", in this order, for facts no section above already shows. */
const contextGroups: { kind: ChunkKind; label: string; hint: string }[] = [
  {
    kind: "guidance",
    label: "Search rules",
    hint: "Applied to every posting Provenfit reviews.",
  },
  {
    kind: "history",
    label: "Application history",
    hint: "Where you have applied, so reviews can say so.",
  },
  { kind: "about", label: "In your words", hint: "How you describe yourself." },
  {
    kind: "preferences",
    label: "Preferences",
    hint: "What you are looking for, as Provenfit reads it.",
  },
  {
    kind: "note",
    label: "Notes",
    hint: "Background that does not fit a section.",
  },
  {
    kind: "project",
    label: "Project details",
    hint: "Extra facts about projects above.",
  },
  { kind: "summary", label: "Other summaries", hint: "" },
  { kind: "skills", label: "Other skills", hint: "" },
  { kind: "education", label: "Other education", hint: "" },
  { kind: "experience", label: "Other experience", hint: "" },
  { kind: "certifications", label: "Certifications", hint: "" },
]

function Section({
  id,
  title,
  action,
  children,
}: {
  id?: string
  title: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-4">
      <div className="flex items-center justify-between gap-3 border-b pb-2">
        <h2 className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** One entry on the page, with its fact's status and actions beside it. */
function Entry({
  fact,
  actions,
  children,
}: {
  fact: Chunk | undefined
  actions: Actions
  children: React.ReactNode
}) {
  const flagged =
    fact && fact.status !== "confirmed" && fact.status !== "retired"
  return (
    <div className="group/entry relative flex gap-3">
      <div className="min-w-0 flex-1">{children}</div>
      <div className="flex shrink-0 items-start gap-1.5">
        {flagged && (
          <Badge
            variant={fact.status === "conflict" ? "destructive" : "outline"}
          >
            {statusLabels[fact.status]}
          </Badge>
        )}
        {fact && (
          <FactMenu
            fact={fact}
            {...actions}
            className="-mt-1 transition-opacity duration-150 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/entry:opacity-100 [@media(hover:hover)]:group-hover/entry:opacity-100"
          />
        )}
      </div>
    </div>
  )
}

/**
 * The profile as a document you read, top to bottom: what needs you, what you want, your work, and the
 * context Provenfit applies behind the scenes. Every entry is a fact, so each one can be asked about,
 * confirmed, or retired in place.
 */
export function ProfileDocument({
  kb,
  onEditPreferences,
  ...actions
}: { kb: KnowledgeBaseView; onEditPreferences: () => void } & Actions) {
  const { profile, preferences } = kb
  const byId = new Map(kb.chunks.map((c) => [c.id, c]))
  const shown = new Set<string>()
  const take = (id: string) => {
    const fact = byId.get(id)
    if (fact) shown.add(id)
    return fact
  }
  const flagged = kb.chunks.filter((c) => c.status !== "confirmed")

  const summary = take("summary")
  const roles = profile.experience.map((role, i) => {
    const fact = kb.chunks.find((c) => c.experienceIndex === i)
    if (fact) shown.add(fact.id)
    return { role, fact }
  })
  const projects = profile.projects.map((project) => ({
    project,
    fact: take(factId("project", project.name)),
  }))
  const skills = profile.skills.map((group) => ({
    group,
    fact: take(factId("skills", group.category)),
  }))
  const education = take("education")
  take("preferences")
  const context = contextGroups
    .map((g) => ({
      ...g,
      facts: kb.chunks.filter((c) => c.kind === g.kind && !shown.has(c.id)),
    }))
    .filter((g) => g.facts.length)

  const wants = [
    preferences.desiredRoles.length > 0 && {
      label: "Roles",
      value: preferences.desiredRoles.join(" · "),
    },
    preferences.seniority && { label: "Level", value: preferences.seniority },
    preferences.locations.length > 0 && {
      label: "Where",
      value: preferences.locations.join(" · "),
    },
    {
      label: "Remote",
      value: preferences.remoteOnly ? "Remote only" : "Remote or on-site",
    },
    preferences.workAuthorization && {
      label: "Authorization",
      value: preferences.workAuthorization,
    },
    preferences.salaryNote && { label: "Pay", value: preferences.salaryNote },
  ].filter((w): w is { label: string; value: string } => Boolean(w))

  return (
    <div className="flex flex-col gap-12">
      {flagged.length > 0 && (
        <Section id="review" title={`Needs your review · ${flagged.length}`}>
          <p className="-mt-1 text-sm text-pretty text-muted-foreground">
            Provenfit will not claim these in an application until you decide.
            Confirm what is right, retire what is wrong, or correct it with
            Provenfit.
          </p>
          <ReviewQueue
            facts={flagged}
            onChanged={actions.onChanged}
            onDiscuss={actions.onDiscuss}
          />
        </Section>
      )}

      <Section title="Summary">
        <Entry fact={summary} actions={actions}>
          <p className="max-w-[65ch] text-[0.9375rem] leading-relaxed text-pretty">
            {profile.summary}
          </p>
        </Entry>
      </Section>

      <Section
        title="Looking for"
        action={
          <Button variant="ghost" size="sm" onClick={onEditPreferences}>
            <SlidersHorizontalIcon data-icon="inline-start" />
            Edit
          </Button>
        }
      >
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[8rem_1fr]">
          {wants.map((w) => (
            <div key={w.label} className="contents">
              <dt className="text-muted-foreground">{w.label}</dt>
              <dd className="text-pretty">{w.value}</dd>
            </div>
          ))}
        </dl>
        {preferences.about && (
          <blockquote className="max-w-[65ch] border-l-2 border-signal-ink/60 pl-4 text-sm leading-relaxed text-pretty text-muted-foreground">
            {preferences.about}
          </blockquote>
        )}
      </Section>

      <Section title="Experience">
        <ol className="flex flex-col gap-8">
          {roles.map(({ role, fact }, i) => (
            <li key={i}>
              <Entry fact={fact} actions={actions}>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                  <h3 className="font-semibold">{role.title}</h3>
                  <p className="shrink-0 text-sm text-muted-foreground tabular-nums">
                    {role.start} – {role.end}
                  </p>
                </div>
                <p className="text-sm text-muted-foreground">
                  {[role.company, role.location].filter(Boolean).join(" · ")}
                </p>
                <ul className="mt-3 flex max-w-[70ch] list-disc flex-col gap-1.5 pl-4 text-[0.9375rem] leading-relaxed marker:text-muted-foreground">
                  {role.bullets.map((b, j) => (
                    <li key={j} className="text-pretty">
                      {b}
                    </li>
                  ))}
                </ul>
              </Entry>
            </li>
          ))}
        </ol>
      </Section>

      {projects.length > 0 && (
        <Section title="Projects">
          <ul className="flex flex-col gap-6">
            {projects.map(({ project, fact }) => {
              const href = project.url ? linkHref(project.url) : null
              return (
                <li key={project.name}>
                  <Entry fact={fact} actions={actions}>
                    <h3 className="flex items-center gap-1.5 font-semibold">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 underline-offset-2 hover:underline"
                        >
                          {project.name}
                          <ExternalLinkIcon
                            className="size-3.5 text-muted-foreground"
                            aria-hidden
                          />
                        </a>
                      ) : (
                        project.name
                      )}
                    </h3>
                    {project.tech.length > 0 && (
                      <p className="mt-0.5 font-mono text-xs leading-relaxed text-muted-foreground">
                        {project.tech.join(" · ")}
                      </p>
                    )}
                    <ProjectText project={project} />
                  </Entry>
                </li>
              )
            })}
          </ul>
        </Section>
      )}

      <Section title="Skills">
        <dl className="flex flex-col gap-3">
          {skills.map(({ group, fact }) => (
            <Entry key={group.category} fact={fact} actions={actions}>
              <div className="grid gap-x-6 gap-y-0.5 text-sm sm:grid-cols-[10rem_1fr]">
                <dt className="text-muted-foreground">{group.category}</dt>
                <dd className="text-pretty">{group.items.join(" · ")}</dd>
              </div>
            </Entry>
          ))}
        </dl>
      </Section>

      <Section title="Education">
        <Entry fact={education} actions={actions}>
          <ul className="flex flex-col gap-3 text-sm">
            {profile.education.map((e, i) => (
              <li
                key={i}
                className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
              >
                <span>
                  <span className="font-medium">{e.degree}</span>
                  <span className="text-muted-foreground">, {e.school}</span>
                  {e.details && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {e.details}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {[e.start, e.end].filter(Boolean).join(" – ")}
                </span>
              </li>
            ))}
          </ul>
        </Entry>
      </Section>

      {context.length > 0 && (
        <Section title="Context Provenfit uses">
          <p className="-mt-1 text-sm text-pretty text-muted-foreground">
            Not printed on your resume, but read by Provenfit when it judges
            jobs and writes applications.
          </p>
          <div className="flex flex-col divide-y rounded-xl border">
            {context.map((group) => (
              <ContextGroup key={group.kind} {...group} actions={actions} />
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}

function ContextGroup({
  label,
  hint,
  facts,
  actions,
}: {
  label: string
  hint: string
  facts: Chunk[]
  actions: Actions
}) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="group/ctx">
      <CollapsibleTrigger className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-medium">
            {label}{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              {facts.length}
            </span>
          </span>
          {hint && (
            <span className="text-xs text-muted-foreground">{hint}</span>
          )}
        </span>
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-data-open/ctx:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="flex flex-col gap-4 px-4 pt-1 pb-4">
          {facts.map((fact) => (
            <li
              key={fact.id}
              className={cn(
                fact.status !== "confirmed" && "rounded-lg bg-destructive/5 p-2"
              )}
            >
              <Entry fact={fact} actions={actions}>
                <p className="text-sm font-medium text-pretty">{fact.title}</p>
                <div className="mt-1 text-muted-foreground">
                  <FactText text={fact.text} />
                </div>
              </Entry>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

function ProjectText({
  project,
}: {
  project: { description: string; tech: string[] }
}) {
  const { lead, bullets } = projectParts(project)
  return (
    <div className="mt-2 flex max-w-[70ch] flex-col gap-2 text-[0.9375rem] leading-relaxed">
      {lead && <p className="text-pretty">{lead}</p>}
      {bullets.length > 0 && (
        <ul className="flex list-disc flex-col gap-1 pl-4 marker:text-muted-foreground">
          {bullets.map((b, i) => (
            <li key={i} className="text-pretty">
              {b}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
