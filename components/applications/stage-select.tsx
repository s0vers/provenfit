"use client"

import { useState, useTransition } from "react"

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export function StageSelect({
  stage,
  stages,
  move,
}: {
  stage: string
  stages: { value: string; label: string }[]
  move: (form: FormData) => Promise<void>
}) {
  const [chosen, setChosen] = useState(stage)
  const [moving, startMove] = useTransition()
  return (
    <Select
      value={chosen}
      items={stages}
      disabled={moving}
      onValueChange={(next) => {
        if (!next || next === chosen) return
        setChosen(next)
        const form = new FormData()
        form.set("stage", next)
        startMove(() => move(form))
      }}
    >
      <SelectTrigger size="sm" aria-label="Stage" className="ml-auto">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {stages.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
