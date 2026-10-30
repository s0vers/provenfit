import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useRouter } from "next/navigation"

import { toast } from "@/components/ui/toast"
import { useTask } from "@/hooks/use-task"
import type { Application } from "@/lib/domain"
import type { TaskKind } from "@/lib/tasks"

/** An instruction of your own, `{ improve: true }` for the one-click ATS pass, or `null` to undo. Resolves true once it saved a change. */
export type Revise = (
  edit: string | { improve: true } | null
) => Promise<boolean>

const failures: Partial<Record<TaskKind, string>> = {
  revise: "Could not revise the resume",
  undo: "Could not undo the edit",
  ats: "Could not score the resume",
  check: "Could not check the claims",
  score: "Could not review the fit",
}

/**
 * Improve, Undo, the score and the claim check share one task per application. This starts it, follows it,
 * and brings the application as the task saved it.
 */
export function useApplicationTask(
  initial: Application,
  initialLive: { id: string; kind: TaskKind } | null
) {
  const router = useRouter()
  const [application, setApplication] = useState(initial)
  // kind is null for a task another tab started, which this page follows without knowing what it is.
  const [live, setLive] = useState<{
    id: string
    kind: TaskKind | null
  } | null>(initialLive)
  const task = useTask(live?.id)
  const [starting, setStarting] = useState(false)
  const busy = starting || task.status === "running"
  const doing = busy ? live?.kind : null
  const settle = useRef<((saved: boolean) => void) | null>(null)
  const noted = useRef<string | null>(null)

  // A task that ends, whichever tab started it, brings the application as it saved it.
  const ended = useEffectEvent(() => {
    const result = task.result as { changed?: boolean; note?: string } | null
    // The ref keeps React's development double-mount from raising the note twice.
    if (result?.changed === false && result.note && noted.current !== live?.id)
      toast.add({ title: result.note, type: "error" })
    noted.current = live?.id ?? null
    settle.current?.(task.status === "done" && result?.changed !== false)
    settle.current = null
    return task.status === "done"
  })
  const over = task.status !== "running" && task.status !== "idle"
  useEffect(() => {
    if (!over || !ended()) return
    const controller = new AbortController()
    fetch(`/api/applications/${application.id}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json() as Promise<Application>
      })
      .then(
        (saved) => {
          setApplication(saved)
          // The resume preview is rendered on the server, so it comes again with the page.
          router.refresh()
        },
        () => {
          if (!controller.signal.aborted)
            toast.add({ title: "Reload to see the change", type: "error" })
        }
      )
    return () => controller.abort()
  }, [over, live?.id, application.id, router])

  /** Starts a task on this application, or follows the one already running: the server answers 409 with its id. */
  async function start(kind: TaskKind, path: string, init: RequestInit) {
    setStarting(true)
    try {
      const response = await fetch(
        `/api/applications/${application.id}/${path}`,
        init
      )
      const data = await response.json().catch(() => ({}))
      if (typeof data.taskId !== "string")
        throw new Error(data.error ?? `HTTP ${response.status}`)
      setLive({ id: data.taskId, kind: response.status === 202 ? kind : null })
      return response.status === 202
    } catch (error) {
      toast.add({
        title: failures[kind],
        description: (error as Error).message,
        type: "error",
      })
      return false
    } finally {
      setStarting(false)
    }
  }

  const score = () => void start("ats", "ats", { method: "POST" })
  const check = () => void start("check", "check", { method: "POST" })
  const review = () => void start("score", "score", { method: "POST" })
  const revise: Revise = async (edit) => {
    const started =
      edit === null
        ? await start("undo", "revise", { method: "DELETE" })
        : await start("revise", "revise", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              typeof edit === "string" ? { instruction: edit } : edit
            ),
          })
    if (!started) return false
    return new Promise<boolean>((resolve) => (settle.current = resolve))
  }

  return {
    application,
    setApplication,
    live,
    task,
    busy,
    doing,
    score,
    check,
    review,
    revise,
  }
}
