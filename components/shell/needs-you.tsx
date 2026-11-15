import { answerGap, decideProposal } from "@/app/actions"
import { ButtonLink } from "@/components/button-link"
import { Submit } from "@/components/submit"
import { Button } from "@/components/ui/button"
import { dailySearchNeedsBudget } from "@/lib/jobs/searches"
import { listLearnings } from "@/lib/learning/learnings"
import { openQuestions, type Question } from "@/lib/learning/questions"
import { getSetting } from "@/lib/settings"
import type { LinkKind } from "@/lib/settings/links"

import { BudgetAsk } from "./budget-ask"

// A few a day, so answering stays a small thing to do.
export const questionsShown = 3

function Ask({
  title,
  detail,
  yes,
  no,
  onYes,
  onNo,
}: {
  title: string
  detail: string
  /** The yes button's words, or a link where the yes is done. */
  yes: React.ReactNode
  no: string
  onYes?: () => Promise<void>
  onNo: () => Promise<void>
}) {
  return (
    <li className="flex items-center gap-2 rounded-card bg-card px-4 py-3.5 shadow-card">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        <div className="truncate text-[13px] text-muted-foreground">{detail}</div>
      </div>
      {onYes ? (
        <form action={onYes}>
          <Submit size="sm">{yes}</Submit>
        </form>
      ) : (
        yes
      )}
      <form action={onNo}>
        <Button type="submit" size="sm" variant="secondary">
          {no}
        </Button>
      </form>
    </li>
  )
}

const linkNames: Record<LinkKind, string> = {
  github: "GitHub profile",
  linkedin: "LinkedIn profile",
  site: "website",
}

/**
 * A gap question, answered in place. A yes to a question becomes a fact. A posting that asks for a link is
 * answered by adding one on Profile, and No stops asking for that kind.
 */
export function GapQuestion({ question }: { question: Question }) {
  const detail = `${question.askedBy} ${question.askedBy === 1 ? "job asks" : "jobs ask"} for it`
  const no = answerGap.bind(null, question.id, false)
  if (question.kind === "link")
    return (
      <Ask
        title={`Add your ${linkNames[question.link]}`}
        detail={detail}
        yes={
          <ButtonLink href="/profile#links" size="sm">
            Add
          </ButtonLink>
        }
        no="No"
        onNo={no}
      />
    )
  return (
    <Ask
      title={question.question}
      detail={detail}
      yes="Yes"
      no="No"
      onYes={answerGap.bind(null, question.id, true)}
      onNo={no}
    />
  )
}

/**
 * What is waiting on the user: a daily search that cannot run for want of a budget, learnings to accept or
 * decline, and the gap questions most reviews share. Each is answered in place, and nothing proposed here is
 * used until it is accepted. Whether the search is off is worked out from what is stored, so it shows whether
 * or not a run has tried and failed.
 */
export async function NeedsYou() {
  const [learnings, questions, searchOff, timeZone] = await Promise.all([
    listLearnings(),
    openQuestions(questionsShown),
    dailySearchNeedsBudget(),
    getSetting("timeZone"),
  ])
  const proposed = learnings.filter((learning) => learning.state === "proposed")
  if (!searchOff && !proposed.length && !questions.length) return null
  return (
    <section className="mb-4">
      <h4 className="mb-2.5 flex items-center gap-2 px-0.5 text-[13px] font-medium text-muted-foreground">
        <span className="size-1.5 rounded-full bg-open" aria-hidden="true" />
        Needs you
      </h4>
      <ul className="flex flex-col gap-2">
        {searchOff && <BudgetAsk timeZone={timeZone} />}
        {proposed.map((learning) => (
          <Ask
            key={learning.id}
            title={`${learning.statement}?`}
            detail={learning.terms.join(", ")}
            yes="Accept"
            no="Decline"
            onYes={decideProposal.bind(null, learning.id, true)}
            onNo={decideProposal.bind(null, learning.id, false)}
          />
        ))}
        {questions.map((question) => (
          <GapQuestion key={question.id} question={question} />
        ))}
      </ul>
    </section>
  )
}
