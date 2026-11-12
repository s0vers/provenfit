"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { ArchiveIcon, ArchiveRestoreIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"

export function ArchiveApplication({
  id,
  archived,
}: {
  id: string
  archived: boolean
}) {
  const router = useRouter()
  const [pending, setPending] = useState(false)

  async function save(next: boolean) {
    const response = await fetch(`/api/applications/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: next }),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    router.refresh()
  }

  async function toggle() {
    setPending(true)
    try {
      await save(!archived)
    } catch {
      setPending(false)
      return toast.add({
        title: archived ? "Could not restore it" : "Could not archive it",
        type: "error",
      })
    }
    toast.add({
      title: archived ? "Restored" : "Archived",
      type: "success",
      actionProps: {
        children: "Undo",
        onClick: () =>
          save(archived).catch(() =>
            toast.add({ title: "Could not undo", type: "error" })
          ),
      },
    })
  }

  const Icon = archived ? ArchiveRestoreIcon : ArchiveIcon
  const label = archived ? "Restore" : "Archive"
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      disabled={pending}
      onClick={toggle}
      aria-label={label}
      title={label}
    >
      <Icon />
    </Button>
  )
}
