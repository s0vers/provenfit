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

// Long enough to read the fact and reach Undo, short enough that the list moves on by itself.
const savedFor = 6000

const linkNames: Record<LinkKind, string> = {
  github: "GitHub profile",
  linkedin: "LinkedIn profile",
  site: "website",
}

/**
 * A gap question, answered in place. A yes to a question becomes a fact, which the row then shows with Undo for
 * a few seconds before the list moves on. A posting that asks for a link is answered by adding one on Profile,
 * and No stops asking for that kind.
 */
export function GapQuestion({ question }: { question: Question }) {
  const router = useRouter()
  const [saved, setSaved] = useState<string | null>(null)
  const [answering, setAnswering] = useState<"yes" | "no" | "undo" | null>(null)
  const [, startTransition] = useTransition()

  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => router.refresh(), savedFor)
    return () => clearTimeout(timer)
  }, [saved, router])

  const run = (step: "yes" | "no" | "undo") =>
    startTransition(async () => {
      setAnswering(step)
      if (step === "undo") {
        await undoGap(question.id)
        setSaved(null)
      } else setSaved(await answerGap(question.id, step === "yes"))
      setAnswering(null)
    })
  const label = (step: "yes" | "no" | "undo") => (
    <>
      {answering === step && <Spinner data-icon="inline-start" />}
      {{ yes: "Yes", no: "No", undo: "Undo" }[step]}
    </>
  )

  if (saved)
    return (
      <AskRow title={<span role="status">Saved to your profile: {saved}</span>}>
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
      <AskRow title={`Add your ${linkNames[question.link]}`} detail={detail}>
        <ButtonLink href="/profile#links" size="sm">
          Add
        </ButtonLink>
        {no}
      </AskRow>
    )
  return (
    <AskRow title={question.question} detail={detail}>
      <Button size="sm" disabled={!!answering} onClick={() => run("yes")}>
        {label("yes")}
      </Button>
      {no}
    </AskRow>
  )
}
