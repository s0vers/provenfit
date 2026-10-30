"use client"

import { createContext, useContext, useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { taskHref, taskLabels, type LiveTaskView } from "@/lib/task-view"
import { cn } from "@/lib/utils"

const POLL_MS = 3000

/** The running tasks now, or null when the list could not be read; the next navigation or poll tries again. */
async function listLive(signal?: AbortSignal) {
  try {
    const response = await fetch("/api/tasks?live=1", { signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return (await response.json()) as LiveTaskView[]
  } catch (error) {
    if (!signal?.aborted)
      console.warn(`Could not list running tasks: ${(error as Error).message}`)
    return null
  }
}

const LiveTasksContext = createContext<LiveTaskView[] | null>(null)

/**
 * Reads the running tasks again on every navigation, and every 3 s while anything runs, for the sidebar list and
 * the header's trigger. It sits outside the sidebar because on a phone the sidebar is a sheet that unmounts when shut.
 */
export function LiveTasksProvider({ children }: { children: React.ReactNode }) {
  const [tasks, setTasks] = useState<LiveTaskView[] | null>(null)
  const pathname = usePathname()
  const busy = Boolean(tasks?.length)
  useEffect(() => {
    const controller = new AbortController()
    const load = () =>
      listLive(controller.signal).then((next) => next && setTasks(next))
    void load()
    const timer = busy ? setInterval(load, POLL_MS) : undefined
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [pathname, busy])
  return (
    <LiveTasksContext.Provider value={tasks}>
      {children}
    </LiveTasksContext.Provider>
  )
}

/** The running tasks, each a link back to its page. initial is the server's list, shown until the first read. */
export function LiveTaskList({ initial }: { initial: LiveTaskView[] }) {
  const tasks = useContext(LiveTasksContext) ?? initial
  if (!tasks.length) return null
  return (
    <SidebarGroup className="mt-auto">
      <SidebarGroupContent>
        <SidebarMenu aria-label="Running tasks">
          {tasks.map((task) => (
            <SidebarMenuItem key={task.id}>
              <SidebarMenuButton
                tooltip={task.detail || taskLabels[task.kind]}
                render={<Link href={taskHref(task)} />}
              >
                <Spinner aria-hidden className="text-signal-ink" />
                <span>{taskLabels[task.kind]}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

/** The header's sidebar trigger, with a dot on phones while a task runs, since the sidebar there is shut. */
export function LiveTaskTrigger({ className }: { className?: string }) {
  const count = useContext(LiveTasksContext)?.length ?? 0
  return (
    <span className={cn("relative inline-flex", className)}>
      <SidebarTrigger
        aria-label={
          count
            ? `Toggle Sidebar, ${count} ${count === 1 ? "task" : "tasks"} running`
            : undefined
        }
      />
      {count > 0 && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-2.5 right-2.5 size-2 rounded-full bg-signal-ink ring-2 ring-background motion-safe:animate-pulse md:hidden"
        />
      )}
    </span>
  )
}
