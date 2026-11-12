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

/** The daily search at a glance: what it repeats and what its last run found. */
export function DailySearchCard({
  daily,
  activeRunId,
}: {
  daily: DailySearchView
  activeRunId: string | null
}) {
  const { last } = daily
  // The last run's outcome, or when the next starts while none has run.
  const status = !daily.enabled
    ? "Off"
    : last?.status === "failed"
      ? `Failed ${last.at}`
      : last?.status === "cancelled"
        ? `Cancelled ${last.at}`
        : last?.status === "running"
          ? "Running"
          : last
            ? `${plural(last.matches, "match", "matches")} · ${last.at}`
            : daily.nextAt
              ? `Next ${daily.nextAt}`
              : "Next within the hour"

  return (
    <Item variant="outline" size="sm">
      <ItemMedia variant="icon">
        <CalendarClockIcon />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="w-full">
          <span className="truncate">Daily: {daily.query}</span>
          {last?.unread && last.id !== activeRunId && <Badge>New</Badge>}
        </ItemTitle>
        <ItemDescription className="tabular-nums">{status}</ItemDescription>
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
