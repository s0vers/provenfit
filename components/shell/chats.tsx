import Link from "next/link"

import { Spinner } from "@/components/ui/spinner"
import { getSetting } from "@/lib/settings"
import { listThreads } from "@/lib/threads"
import { cn } from "@/lib/utils"
import { runningThreads } from "@/lib/worker/tasks"

/** How long ago something was said, as short as a list row allows: "now", "5m", "3h", "2d", then the date. */
function ago(then: Date, now: Date, timeZone: string) {
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000)
  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d`
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone }).format(then)
}

/**
 * The user's chats, most recently active first, each a link to its address. A chat a reply is running in shows
 * a spinner, read when the list is drawn, not pushed live. The Today panel and the side sheet both show it.
 */
export async function Chats({
  current,
}: {
  /** The chat open beside the list, marked as the current page. */
  current: string | null
}) {
  const [chats, running, zone] = await Promise.all([
    listThreads(),
    runningThreads(),
    getSetting("timeZone"),
  ])
  const now = new Date()
  const timeZone = zone ?? "UTC"
  if (!chats.length)
    return (
      <p className="px-0.5 text-[13px] text-muted-foreground">
        Chats appear here once you send a first message.
      </p>
    )
  return (
    <ul className="flex flex-col gap-0.5">
      {chats.map((chat) => (
        <li key={chat.id}>
          <Link
            href={`/chat/${chat.id}`}
            aria-current={chat.id === current ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-xl px-2.5 outline-none",
              "transition-[background-color,box-shadow] duration-150 ease-out-soft",
              "hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring",
              chat.id === current && "bg-secondary",
            )}
          >
            <span className="min-w-0 flex-1 truncate">{chat.label}</span>
            {running.has(chat.id) && (
              <Spinner aria-label="Replying" className="size-3.5 flex-none text-muted-foreground" />
            )}
            <span className="flex-none text-xs text-muted-foreground tabular-nums">
              {ago(chat.updatedAt, now, timeZone)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
