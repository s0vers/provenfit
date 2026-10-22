"use client"

import { useState } from "react"
import Link from "next/link"
import {
  CheckIcon,
  HistoryIcon,
  MapPinIcon,
  SearchIcon,
  SlidersHorizontalIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  sourceIds,
  sourceInfo,
  type SearchCriteria,
  type SourceId,
} from "@/lib/domain"

export type RecentRun = {
  id: string
  query: string
  createdAt: string
  judged: number
  written: number
  scheduled: boolean
}

const sliderValue = (value: number | readonly number[]) =>
  Array.isArray(value) ? value[0] : (value as number)

/**
 * The one primary action on the search page, kept in a single row: what, where, go. Everything that tunes a
 * search lives one click away in Settings and is summarized underneath, so nothing is hidden and nothing
 * pushes the button below the fold.
 */
export function SearchBar({
  defaults,
  running,
  onSubmit,
  recentRuns,
  activeRunId,
  remembered,
  onForget,
  daily,
  onDailyChange,
  webSearch,
}: {
  defaults: SearchCriteria
  running: boolean
  onSubmit: (criteria: SearchCriteria) => void
  recentRuns: RecentRun[]
  activeRunId: string | null
  remembered: number
  onForget: () => void
  /** Whether the daily search is on; with it on, each search run here becomes the one repeated. */
  daily: boolean
  onDailyChange: (enabled: boolean, criteria: SearchCriteria) => void
  /** Whether the configured model provider can search the web. */
  webSearch: boolean
}) {
  const [criteria, setCriteria] = useState(() =>
    webSearch
      ? defaults
      : { ...defaults, sources: defaults.sources.filter((s) => s !== "web") }
  )
  const set = <K extends keyof SearchCriteria>(
    key: K,
    value: SearchCriteria[K]
  ) => setCriteria((c) => ({ ...c, [key]: value }))
  const valid = criteria.query.trim().length >= 2 && criteria.sources.length > 0
  const cleaned = {
    ...criteria,
    query: criteria.query.trim(),
    location: criteria.location.trim(),
  }

  const summary = [
    criteria.remoteOnly ? "Remote only" : "Remote or on-site",
    `Match at ${criteria.minScore}+`,
    `Review top ${criteria.maxJudged}`,
    criteria.maxGenerated
      ? `Write up to ${criteria.maxGenerated}`
      : "No automatic writing",
    `${criteria.sources.length} ${criteria.sources.length === 1 ? "board" : "boards"}`,
    criteria.includeSeen ? "Showing seen jobs" : `Hiding ${remembered} seen`,
    criteria.onlyEligible ? "Only jobs open to you" : "Any location",
    ...(daily ? ["Repeats daily"] : []),
  ]

  return (
    <form
      className="@container flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-[0_1px_2px_oklch(0_0_0/0.04),0_8px_24px_-12px_oklch(0_0_0/0.12)] sm:p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || running) return
        onSubmit(cleaned)
        if (daily) onDailyChange(true, cleaned)
      }}
    >
      {/* Row layout follows the form's own width, not the window's: the sidebar takes 256px at desktop sizes. */}
      <div className="flex flex-col gap-2 @3xl:flex-row">
        <InputGroup className="h-11 @3xl:flex-1">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={criteria.query}
            onChange={(e) => set("query", e.target.value)}
            placeholder="Role or keywords, like frontend engineer"
            aria-label="Role or keywords"
            spellCheck={false}
            autoComplete="off"
            className="text-base"
          />
        </InputGroup>
        <InputGroup className="h-11 @3xl:w-60">
          <InputGroupAddon>
            <MapPinIcon />
          </InputGroupAddon>
          <InputGroupInput
            value={criteria.location}
            onChange={(e) => set("location", e.target.value)}
            placeholder="Anywhere"
            aria-label="Location"
            spellCheck={false}
            className="text-base"
          />
        </InputGroup>
        <div className="flex gap-2">
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="icon-lg"
                  className="size-11 rounded-xl"
                  aria-label="Search settings"
                />
              }
            >
              <SlidersHorizontalIcon />
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="w-[min(24rem,calc(100vw-2rem))]"
            >
              <SettingsPanel
                criteria={criteria}
                set={set}
                remembered={remembered}
                onForget={onForget}
                daily={daily}
                onDailyChange={(v) => onDailyChange(v, cleaned)}
                canRepeat={valid}
                webSearch={webSearch}
              />
            </PopoverContent>
          </Popover>
          {recentRuns.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-lg"
                    className="size-11 rounded-xl"
                    aria-label="Recent searches"
                  />
                }
              >
                <HistoryIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Recent searches</DropdownMenuLabel>
                  {recentRuns.map((r) => (
                    <DropdownMenuItem
                      key={r.id}
                      render={<Link href={`/search?run=${r.id}`} />}
                      className="justify-between gap-3"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {r.id === activeRunId ? (
                          <CheckIcon />
                        ) : (
                          <span className="size-4" />
                        )}
                        <span className="truncate">{r.query}</span>
                        {r.scheduled && <Badge variant="outline">Daily</Badge>}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {r.judged} reviewed · {r.written} written
                      </span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            type="submit"
            variant="signal"
            size="xl"
            className="flex-1 @3xl:flex-none"
            disabled={running || !valid}
          >
            {running ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SearchIcon data-icon="inline-start" />
            )}
            {running ? "Searching" : "Find jobs"}
          </Button>
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-muted-foreground">
        {summary.map((item, i) => (
          <span key={item} className="flex items-center gap-2">
            {i > 0 && (
              <span aria-hidden className="size-1 rounded-full bg-border" />
            )}
            {item}
          </span>
        ))}
      </p>
    </form>
  )
}

function SettingsPanel({
  criteria,
  set,
  remembered,
  onForget,
  daily,
  onDailyChange,
  canRepeat,
  webSearch,
}: {
  criteria: SearchCriteria
  set: <K extends keyof SearchCriteria>(
    key: K,
    value: SearchCriteria[K]
  ) => void
  remembered: number
  onForget: () => void
  daily: boolean
  onDailyChange: (enabled: boolean) => void
  canRepeat: boolean
  webSearch: boolean
}) {
  return (
    <FieldGroup className="gap-5">
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>Repeat daily</FieldTitle>
          <FieldDescription>
            Runs this search once a day while Provenfit is running and tells you
            when it finds new matches. Each search you run with this on becomes
            the one repeated.
          </FieldDescription>
        </FieldContent>
        <Switch
          checked={daily}
          disabled={!canRepeat && !daily}
          onCheckedChange={onDailyChange}
          aria-label="Repeat daily"
        />
      </Field>
      <Separator />
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>Remote only</FieldTitle>
          <FieldDescription>
            On-site postings are dropped before any model reads them.
          </FieldDescription>
        </FieldContent>
        <Switch
          checked={criteria.remoteOnly}
          onCheckedChange={(v) => set("remoteOnly", v)}
          aria-label="Remote only"
        />
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>Show jobs I have seen</FieldTitle>
          <FieldDescription>
            {remembered} remembered, including reposts under new titles.{" "}
            {remembered > 0 && (
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-auto p-0 text-xs"
                onClick={onForget}
              >
                Forget them
              </Button>
            )}
          </FieldDescription>
        </FieldContent>
        <Switch
          checked={criteria.includeSeen}
          onCheckedChange={(v) => set("includeSeen", v)}
          aria-label="Show jobs I have seen"
        />
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>Only jobs open to me</FieldTitle>
          <FieldDescription>
            Leaves out postings that only hire in places that exclude where you
            live, using your location and preferences.
          </FieldDescription>
        </FieldContent>
        <Switch
          checked={criteria.onlyEligible}
          onCheckedChange={(v) => set("onlyEligible", v)}
          aria-label="Only jobs open to me"
        />
      </Field>
      <Separator />
      <Field>
        <div className="flex items-center justify-between">
          <FieldTitle>Match threshold</FieldTitle>
          <span className="font-mono text-sm tabular-nums">
            {criteria.minScore}
          </span>
        </div>
        <Slider
          value={criteria.minScore}
          min={40}
          max={95}
          step={5}
          onValueChange={(v) => set("minScore", sliderValue(v))}
          aria-label="Match threshold"
        />
        <FieldDescription>
          Jobs scored at or above this get a letter and resume written.
        </FieldDescription>
      </Field>
      <div className="grid grid-cols-2 gap-5">
        <Field>
          <div className="flex items-center justify-between">
            <FieldTitle>Review</FieldTitle>
            <span className="font-mono text-sm tabular-nums">
              {criteria.maxJudged}
            </span>
          </div>
          <Slider
            value={criteria.maxJudged}
            min={1}
            max={12}
            onValueChange={(v) => set("maxJudged", sliderValue(v))}
            aria-label="Jobs to review"
          />
        </Field>
        <Field>
          <div className="flex items-center justify-between">
            <FieldTitle>Write</FieldTitle>
            <span className="font-mono text-sm tabular-nums">
              {criteria.maxGenerated}
            </span>
          </div>
          <Slider
            value={criteria.maxGenerated}
            min={0}
            max={5}
            onValueChange={(v) => set("maxGenerated", sliderValue(v))}
            aria-label="Applications to write"
          />
        </Field>
      </div>
      <Separator />
      <FieldSet>
        <FieldLegend variant="label">Job boards</FieldLegend>
        <ToggleGroup
          multiple
          variant="outline"
          size="sm"
          spacing={1}
          value={criteria.sources}
          onValueChange={(value) => set("sources", value as SourceId[])}
          className="flex-wrap"
        >
          {sourceIds.map((id) => (
            <ToggleGroupItem
              key={id}
              value={id}
              disabled={id === "web" && !webSearch}
            >
              {criteria.sources.includes(id) && (
                <CheckIcon data-icon="inline-start" />
              )}
              {sourceInfo[id].label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <FieldDescription>
          {webSearch
            ? "Web search looks beyond the boards, centered on where you live. It adds about a minute and is the costliest step in a search."
            : "Web search needs an Anthropic, OpenAI, or Google key. Your model provider has no search of its own, so searches use the job boards."}
        </FieldDescription>
      </FieldSet>
    </FieldGroup>
  )
}
