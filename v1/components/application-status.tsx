"use client"

import { useState } from "react"

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import {
  applicationStatuses,
  applicationStatusLabels,
  type ApplicationStatus,
} from "@/lib/domain"

export function ApplicationStatusSelect({
  id,
  initial,
}: {
  id: string
  initial: ApplicationStatus
}) {
  const [status, setStatus] = useState(initial)

  async function change(next: ApplicationStatus) {
    const previous = status
    setStatus(next)
    try {
      const response = await fetch(`/api/applications/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
    } catch {
      setStatus(previous)
      toast.add({ title: "Could not update the status", type: "error" })
    }
  }

  return (
    <Select
      value={status}
      onValueChange={(value) => value && change(value as ApplicationStatus)}
    >
      <SelectTrigger size="sm" className="w-36" aria-label="Application status">
        <SelectValue>
          {(value: ApplicationStatus) => applicationStatusLabels[value]}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {applicationStatuses.map((s) => (
            <SelectItem key={s} value={s}>
              {applicationStatusLabels[s]}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
