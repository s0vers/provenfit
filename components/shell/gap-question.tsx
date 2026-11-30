"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import { answerGap, undoGap } from "@/app/actions"
import { ButtonLink } from "@/components/button-link"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { Question } from "@/lib/learning/questions"
import type { LinkKind } from "@/lib/settings/links"

import { AskRow } from "./ask-row"

const savedFor = 6000

const linkNames: Record<LinkKind, string> = {
  github: "GitHub profile",
  linkedin: "LinkedIn profile",
  site: "website",
}

export function GapQuestion({ question, framed = true }: { question: Question; framed?: boolean }) {
  const router = useRouter()
  const [saved, setSaved] = useState<string | null>(null)
  const [pressed, setPressed] = useState<"yes" | "no" | "undo" | null>(null)
  const [pending, startTransition] = useTransition()
  const answering = pending ? pressed : null

  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => router.refresh(), savedFor)
    return () => clearTimeout(timer)
  }, [saved, router])

  const run = (step: "yes" | "no" | "undo") => {
    if (pending) return
    setPressed(step)
    startTransition(async () => {
      if (step === "undo") {
        await undoGap(question.id)
        setSaved(null)
      } else setSaved(await answerGap(question.id, step === "yes"))
    })
  }
  const label = (step: "yes" | "no" | "undo") => (
    <>
      {answering === step && <Spinner data-icon="inline-start" />}
      {{ yes: "Yes", no: "No", undo: "Undo" }[step]}
    </>
  )

  if (saved)
    return (
      <AskRow framed={framed} title={<span role="status">Saved to your profile: {saved}</span>}>
        <Button size="sm" variant="secondary" disabled={!!answering} onClick={() => run("undo")}>
          {label("undo")}
        </Button>
      </AskRow>
    )

  const detail = `${question.askedBy} ${question.askedBy === 1 ? "job asks" : "jobs ask"} for it`
  const no = (
    <Button size="sm" variant="secondary" disabled={!!answering} onClick={() => run("no")}>
      {label("no")}
    </Button>
  )
  if (question.kind === "link")
    return (
      <AskRow framed={framed} title={`Add your ${linkNames[question.link]}`} detail={detail}>
        <ButtonLink href="/profile#links" size="sm">
          Add
        </ButtonLink>
        {no}
      </AskRow>
    )
  return (
    <AskRow framed={framed} title={question.question} detail={detail}>
      <Button size="sm" disabled={!!answering} onClick={() => run("yes")}>
        {label("yes")}
      </Button>
      {no}
    </AskRow>
  )
}
