import { answerGap, decideProposal } from "@/app/actions"
import { listLearnings } from "@/lib/learning/learnings"
import { openQuestions } from "@/lib/learning/questions"

// A few a day, so answering stays a small thing to do.
const questionsShown = 3

const button =
  "h-7.5 rounded-full px-3.5 text-[13px] font-medium outline-none transition-transform duration-150 focus-visible:shadow-focus active:scale-[0.97]"
const primary = `${button} bg-proof text-white`
const secondary = `${button} bg-sunk`

function Item({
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
    <div className="flex items-center gap-2 rounded-card px-4 py-3.5 shadow-card">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        <div className="truncate text-[13px] text-muted">{detail}</div>
      </div>
      <form action={onYes}>
        <button className={primary}>{yes}</button>
      </form>
      <form action={onNo}>
        <button className={secondary}>{no}</button>
      </form>
    </div>
  )
}

/**
 * What is waiting on the user: learnings to accept or decline, and the gap questions most reviews share. Each
 * is answered with one press, and nothing proposed here is used until it is accepted.
 */
export async function NeedsYou() {
  const [learnings, questions] = await Promise.all([listLearnings(), openQuestions(questionsShown)])
  const proposed = learnings.filter((learning) => learning.state === "proposed")
  if (!proposed.length && !questions.length) return null
  return (
    <section>
      <h3 className="mt-5.5 mb-2.5 px-0.5 text-[13px] font-medium text-muted">Needs you</h3>
      <div className="flex flex-col gap-2">
        {proposed.map((learning) => (
          <Item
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
          <Item
            key={question.id}
            title={`${question.requirement}?`}
            detail={`${question.askedBy} ${question.askedBy === 1 ? "job asks" : "jobs ask"} for it`}
            yes="Yes"
            no="No"
            onYes={answerGap.bind(null, question.id, true)}
            onNo={answerGap.bind(null, question.id, false)}
          />
        ))}
      </div>
    </section>
  )
}
