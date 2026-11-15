import { decideProposal } from "@/app/actions"
import { Submit } from "@/components/submit"
import { Button } from "@/components/ui/button"
import { dailySearchNeedsBudget } from "@/lib/jobs/searches"
import { listLearnings } from "@/lib/learning/learnings"
import { openQuestions } from "@/lib/learning/questions"
import { getSetting } from "@/lib/settings"

import { AskRow } from "./ask-row"
import { BudgetAsk } from "./budget-ask"
import { GapQuestion } from "./gap-question"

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
  yes: string
  no: string
  onYes: () => Promise<void>
  onNo: () => Promise<void>
}) {
  return (
    <AskRow title={title} detail={detail}>
      <form action={onYes}>
        <Submit size="sm">{yes}</Submit>
      </form>
      <form action={onNo}>
        <Button type="submit" size="sm" variant="secondary">
          {no}
        </Button>
      </form>
    </AskRow>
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
    // Its own part of the Today panel, above Jobs, so it never scrolls away with them. Capped, so a long list
    // scrolls here and leaves Jobs and Chats their room.
    <section aria-label="Needs you" className="flex max-h-[30%] min-h-0 flex-none flex-col">
      <h3 className="mt-5 mb-1 flex flex-none items-center gap-2 px-5.5 text-[13px] font-medium text-muted-foreground">
        <span className="size-1.5 rounded-full bg-open" aria-hidden="true" />
        Needs you
      </h3>
      {/* Padded inside the scrolling, so the cards' shadows are not clipped at its edges. */}
      <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto px-5 pt-1.5 pb-3">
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
