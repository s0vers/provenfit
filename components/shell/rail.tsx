import Link from "next/link"
import type { ReactNode } from "react"

import {
  ApplicationsIcon,
  ChatIcon,
  JobsIcon,
  Logo,
  MemoryIcon,
  ProfileIcon,
  SearchesIcon,
  SettingsIcon,
} from "@/components/icons"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

export type Destination =
  | "chat"
  | "jobs"
  | "profile"
  | "searches"
  | "applications"
  | "memory"
  | "settings"

type Entry = { id: Destination; href: string; label: string; icon: ReactNode }

const destinations: Entry[] = [
  { id: "chat", href: "/", label: "Chat", icon: <ChatIcon /> },
  { id: "jobs", href: "/jobs", label: "Jobs", icon: <JobsIcon /> },
  { id: "profile", href: "/profile", label: "Profile", icon: <ProfileIcon /> },
  { id: "searches", href: "/searches", label: "Searches", icon: <SearchesIcon /> },
  { id: "applications", href: "/applications", label: "Applications", icon: <ApplicationsIcon /> },
  { id: "memory", href: "/memory", label: "Memory", icon: <MemoryIcon /> },
]
const settings: Entry = {
  id: "settings",
  href: "/settings",
  label: "Settings",
  icon: <SettingsIcon />,
}

function RailLink({ entry, current }: { entry: Entry; current: Destination }) {
  const active = entry.id === current
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            href={entry.href}
            aria-label={entry.label}
            aria-current={active ? "page" : undefined}
            className={cn(
              "grid size-10 place-items-center rounded-xl text-muted-foreground outline-none",
              "transition-[color,background-color,box-shadow] duration-150 ease-out-soft",
              "hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              active && "bg-card text-primary shadow-card hover:text-primary",
            )}
          />
        }
      >
        {entry.icon}
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {entry.label}
      </TooltipContent>
    </Tooltip>
  )
}

/** The narrow column of destinations. Each is an icon whose name shows on hover and to a screen reader. */
export function Rail({ current }: { current: Destination }) {
  return (
    <nav aria-label="Main" className="flex w-13 flex-none flex-col items-center gap-1.5 py-2">
      <span className="mb-2.5 grid size-9 place-items-center">
        <Logo className="size-7" />
      </span>
      {destinations.map((entry) => (
        <RailLink key={entry.id} entry={entry} current={current} />
      ))}
      <span className="flex-1" />
      <RailLink entry={settings} current={current} />
    </nav>
  )
}
