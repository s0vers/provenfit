"use client"

import { useState } from "react"
import { SaveIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  FieldTitle,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import type { ChangeSummary, Preferences } from "@/lib/domain"
import { describeChanges } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { KnowledgeBaseView } from "@/lib/views"

const seniorities = [
  "Intern",
  "Junior",
  "Mid-level",
  "Senior",
  "Staff",
  "Principal",
  "Lead or manager",
]

/** Field by field: Postgres jsonb reorders object keys, so comparing serialized objects reports false changes. */
const samePreferences = (a: Preferences, b: Preferences) =>
  a.about === b.about &&
  a.desiredRoles.join("|") === b.desiredRoles.join("|") &&
  a.locations.join("|") === b.locations.join("|") &&
  a.remoteOnly === b.remoteOnly &&
  a.seniority === b.seniority &&
  a.workAuthorization === b.workAuthorization &&
  a.salaryNote === b.salaryNote

const splitList = (value: string) =>
  value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)

/** Saving rewrites only the about-me and preferences facts; every other fact keeps its vector and history. */
export function PreferencesForm({
  kb,
  onSaved,
}: {
  kb: KnowledgeBaseView
  onSaved: (kb: KnowledgeBaseView) => void
}) {
  const initial = kb.preferences
  const [about, setAbout] = useState(initial.about)
  const [roles, setRoles] = useState(initial.desiredRoles.join(", "))
  const [locations, setLocations] = useState(initial.locations.join(", "))
  const [remoteOnly, setRemoteOnly] = useState(initial.remoteOnly)
  const [seniority, setSeniority] = useState(initial.seniority)
  const [workAuthorization, setWorkAuthorization] = useState(
    initial.workAuthorization
  )
  const [salaryNote, setSalaryNote] = useState(initial.salaryNote)
  const [pending, setPending] = useState(false)

  function preferencesNow(): Preferences {
    return {
      about,
      desiredRoles: splitList(roles),
      locations: splitList(locations),
      remoteOnly,
      seniority,
      workAuthorization,
      salaryNote,
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    try {
      const response = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preferencesNow()),
      })
      const data = (await response.json()) as {
        kb: KnowledgeBaseView
        summary: ChangeSummary
        error?: string
      }
      if (!response.ok)
        throw new Error(data.error ?? "Could not save your preferences.")
      onSaved(data.kb)
      toast.add({
        title: "Preferences saved",
        description: describeChanges(data.summary),
        type: "success",
      })
    } catch (error) {
      toast.add({
        title: "Something went wrong",
        description: (error as Error).message,
        type: "error",
      })
    } finally {
      setPending(false)
    }
  }

  const dirty = !samePreferences(initial, preferencesNow())

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault()
          e.currentTarget.requestSubmit()
        }
      }}
      className="flex flex-col gap-4"
    >
      <Card size="sm">
        <CardHeader>
          <CardTitle>Preferences</CardTitle>
          <CardDescription>
            What you want next. The chat can change these too.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="about">About you</FieldLabel>
              <Textarea
                id="about"
                rows={4}
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                placeholder="What you are best at, what you want next, the kind of team you work well in."
              />
            </Field>
            <FieldSeparator />
            <Field>
              <FieldLabel htmlFor="roles">Target roles</FieldLabel>
              <Input
                id="roles"
                value={roles}
                onChange={(e) => setRoles(e.target.value)}
                placeholder="Senior Frontend Engineer, Full-stack Engineer"
              />
              <FieldDescription>
                Separate with commas. The first one is the default search.
              </FieldDescription>
            </Field>
            <div className="grid gap-6 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="seniority">Seniority</FieldLabel>
                <Select
                  value={seniority || null}
                  onValueChange={(value) => setSeniority(value ?? "")}
                >
                  <SelectTrigger id="seniority" className="w-full">
                    <SelectValue placeholder="Choose a level" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {seniorities.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="locations">Preferred locations</FieldLabel>
                <Input
                  id="locations"
                  value={locations}
                  onChange={(e) => setLocations(e.target.value)}
                  placeholder="Canada, Remote"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="authorization">
                  Work authorization
                </FieldLabel>
                <Input
                  id="authorization"
                  value={workAuthorization}
                  onChange={(e) => setWorkAuthorization(e.target.value)}
                  placeholder="Canadian citizen"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="salary">Compensation note</FieldLabel>
                <Input
                  id="salary"
                  value={salaryNote}
                  onChange={(e) => setSalaryNote(e.target.value)}
                  placeholder="BDT 150k a month or more"
                />
              </Field>
            </div>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>Remote only</FieldTitle>
                <FieldDescription>
                  Postings that need you on site are filtered out before any
                  model call.
                </FieldDescription>
              </FieldContent>
              <Switch
                checked={remoteOnly}
                onCheckedChange={setRemoteOnly}
                aria-label="Remote only"
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
      <div
        className={cn(
          "sticky bottom-4 z-10 flex items-center justify-between gap-3 rounded-xl border bg-background/95 py-2.5 pr-2.5 pl-4 shadow-[0_8px_24px_-8px_oklch(0_0_0/0.18)] backdrop-blur transition-[border-color] duration-150",
          dirty && "border-signal-ink/40"
        )}
      >
        <p className="flex min-w-0 items-center gap-2 text-sm">
          <span
            aria-hidden
            className={cn(
              "size-2 shrink-0 rounded-full",
              dirty ? "bg-signal-ink" : "bg-muted-foreground/40"
            )}
          />
          <span className="truncate">
            {pending
              ? "Saving"
              : dirty
                ? "You have unsaved changes."
                : "Everything is saved."}
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Kbd className="hidden md:inline-flex">Ctrl ↵</Kbd>
          <Button
            type="submit"
            variant={dirty ? "signal" : "outline"}
            size="lg"
            disabled={pending || !dirty}
          >
            {pending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SaveIcon data-icon="inline-start" />
            )}
            Save preferences
          </Button>
        </div>
      </div>
    </form>
  )
}
