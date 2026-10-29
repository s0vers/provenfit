"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { taskHref, taskLabels, type LiveTaskView } from "@/lib/task-view"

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

/**
 * The running tasks, each a link back to its page. It reads the list again on every navigation, and every 3 s
 * while anything runs, so a task started on one page stays in reach from all the others.
 */
export function LiveTaskList({ initial }: { initial: LiveTaskView[] }) {
  const [tasks, setTasks] = useState(initial)
  const pathname = usePathname()
  const busy = tasks.length > 0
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

  if (!busy) return null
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
