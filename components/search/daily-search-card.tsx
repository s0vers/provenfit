import Link from "next/link"
import { CalendarClockIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import type { DailySearchView } from "@/lib/daily-search"

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

/** The daily search at a glance: what it repeats, what its last run found, and when it runs next. */
export function DailySearchCard({
  daily,
  activeRunId,
}: {
  daily: DailySearchView
  activeRunId: string | null
}) {
  const { last } = daily
  const next = !daily.enabled
    ? "Off. Turn it on in search settings."
    : daily.nextAt
      ? `Next run after ${daily.nextAt}, while Provenfit is running.`
      : "Runs within the hour while Provenfit is running."
  const result =
    last &&
    (last.status === "failed"
      ? `Last run ${last.at} failed.`
      : last.status === "running"
        ? `Running since ${last.at}.`
        : `Last run ${last.at}: ${plural(last.reviewed, "posting", "postings")} reviewed, ${plural(last.matches, "match", "matches")}${
            last.written
              ? `, ${plural(last.written, "draft", "drafts")} written`
              : ""
          }.`)

  return (
    <Item variant="outline" size="sm">
      <ItemMedia variant="icon">
        <CalendarClockIcon />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="w-full">
          <span className="truncate">Daily search: {daily.query}</span>
          {last?.unread && last.id !== activeRunId && <Badge>New</Badge>}
        </ItemTitle>
        <ItemDescription>
          {result} {next}
        </ItemDescription>
      </ItemContent>
      {last && last.id !== activeRunId && (
        <ItemActions>
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link href={`/search?run=${last.id}`} />}
          >
            Open
          </Button>
        </ItemActions>
      )}
    </Item>
  )
}
