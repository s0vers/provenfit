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
  defaultSources,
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
 * search lives one click away in Settings, whose badge counts the filters on, so nothing pushes the list down.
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
  adzuna,
  planTitles,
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
  /** Whether an Adzuna key is set. */
  adzuna: boolean
  /** What an empty search looks for. */
  planTitles: string[]
}) {
  const unavailable = (id: SourceId) =>
    (id === "web" && !webSearch) || (id === "adzuna" && !adzuna)
  const [criteria, setCriteria] = useState(() => ({
    ...defaults,
    sources: defaults.sources.filter((s) => !unavailable(s)),
  }))
  const set = <K extends keyof SearchCriteria>(
    key: K,
    value: SearchCriteria[K]
  ) => setCriteria((c) => ({ ...c, [key]: value }))
  const valid = criteria.sources.length > 0
  const cleaned = {
    ...criteria,
    query: criteria.query.trim(),
    location: criteria.location.trim(),
  }

  // What narrows the list beyond the defaults; the settings themselves are in the popover.
  const filters = [
    criteria.remoteOnly,
    criteria.onlyEligible,
    defaultSources(webSearch).some((id) => !criteria.sources.includes(id)),
  ].filter(Boolean).length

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
            placeholder={planTitles.join(", ")}
            aria-label="Role or keywords"
            spellCheck={false}
            autoComplete="off"
            className="text-base text-ellipsis"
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
                  className="relative size-11 rounded-xl"
                  aria-label={
                    filters
                      ? `Search settings, ${filters} ${filters === 1 ? "filter" : "filters"} on`
                      : "Search settings"
                  }
                />
              }
            >
              <SlidersHorizontalIcon />
              {filters > 0 && (
                <Badge
                  aria-hidden
                  className="absolute -top-1.5 -right-1.5 h-4.5 min-w-4.5 px-1 tabular-nums"
                >
                  {filters}
                </Badge>
              )}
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
                adzuna={adzuna}
                unavailable={unavailable}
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
  adzuna,
  unavailable,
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
  adzuna: boolean
  unavailable: (id: SourceId) => boolean
}) {
  return (
    <FieldGroup className="gap-5">
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>Repeat daily</FieldTitle>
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
            {remembered} remembered{" "}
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
      </Field>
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
            <ToggleGroupItem key={id} value={id} disabled={unavailable(id)}>
              {criteria.sources.includes(id) && (
                <CheckIcon data-icon="inline-start" />
              )}
              {sourceInfo[id].label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {!webSearch && (
          <FieldDescription>
            Web search needs an Anthropic, OpenAI, or Google key.
          </FieldDescription>
        )}
        {!adzuna && (
          <FieldDescription>
            Adzuna needs your own free key from{" "}
            <a
              href="https://developer.adzuna.com/signup"
              target="_blank"
              rel="noreferrer"
            >
              developer.adzuna.com
            </a>
            .
          </FieldDescription>
        )}
      </FieldSet>
    </FieldGroup>
  )
}
