import Link from "next/link"

import { ApplicationsIcon, ChatIcon, CheckIcon, MemoryIcon, SettingsIcon } from "@/components/icons"

const item =
  "grid size-10 place-items-center rounded-xl text-muted outline-none transition-colors duration-150 hover:text-ink focus-visible:shadow-focus"
const active = "bg-pane text-proof shadow-card hover:text-proof"

/** The narrow column of destinations. A destination appears here when its page exists. */
export function Rail({ current }: { current: "chat" | "applications" | "memory" | "settings" }) {
  return (
    <nav aria-label="Main" className="flex w-13 flex-none flex-col items-center gap-1.5 py-2">
      <span className="mb-2.5 grid size-9 place-items-center rounded-xl bg-proof text-white">
        <CheckIcon />
      </span>
      <Link
        href="/"
        aria-label="Chat"
        aria-current={current === "chat" ? "page" : undefined}
        className={`${item} ${current === "chat" ? active : ""}`}
      >
        <ChatIcon />
      </Link>
      <Link
        href="/applications"
        aria-label="Applications"
        aria-current={current === "applications" ? "page" : undefined}
        className={`${item} ${current === "applications" ? active : ""}`}
      >
        <ApplicationsIcon />
      </Link>
      <Link
        href="/memory"
        aria-label="Memory"
        aria-current={current === "memory" ? "page" : undefined}
        className={`${item} ${current === "memory" ? active : ""}`}
      >
        <MemoryIcon />
      </Link>
      <span className="flex-1" />
      <Link
        href="/settings"
        aria-label="Settings"
        aria-current={current === "settings" ? "page" : undefined}
        className={`${item} ${current === "settings" ? active : ""}`}
      >
        <SettingsIcon />
      </Link>
    </nav>
  )
}
