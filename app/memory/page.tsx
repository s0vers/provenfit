import { connection } from "next/server"

import { changeLearning, decideProposal, removeLearning, switchLearning } from "@/app/actions"
import { Rail } from "@/components/shell/rail"
import { listLearnings, type Learning } from "@/lib/learning/learnings"

export const metadata = { title: "Memory · Provenfit" }

const button =
  "h-7.5 rounded-full px-3.5 text-[13px] font-medium outline-none focus-visible:shadow-focus"
const field =
  "shadow-field focus-visible:shadow-focus h-9 w-full rounded-xl bg-pane px-3 text-sm outline-none"

const directions = { avoid: "Ranks lower", prefer: "Ranks higher" }

function LearningCard({ learning }: { learning: Learning }) {
  const { id, statement, direction, terms, state, enabled, reason } = learning
  return (
    <li className="rounded-card p-4 shadow-card">
      <div className="flex items-center gap-2.5">
        <h3 className="min-w-0 flex-1 text-sm font-medium">{statement}</h3>
        <span className="rounded-full bg-sunk px-2.5 py-0.5 text-xs font-medium text-muted">
          {directions[direction]}
        </span>
      </div>
      <p className="mt-0.5 text-[13px] text-muted">{terms.join(", ")}</p>
      {reason && <p className="mt-2 text-[13px]">You said: {reason}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {state === "proposed" && (
          <>
            <form action={decideProposal.bind(null, id, true)}>
              <button className={`${button} bg-proof text-white`}>Accept</button>
            </form>
            <form action={decideProposal.bind(null, id, false)}>
              <button className={`${button} bg-sunk`}>Decline</button>
            </form>
          </>
        )}
        {state === "approved" && (
          <form action={switchLearning.bind(null, id, !enabled)}>
            <button className={`${button} bg-sunk`} aria-pressed={enabled}>
              {enabled ? "Switch off" : "Switch on"}
            </button>
          </form>
        )}
        <form action={removeLearning.bind(null, id)}>
          <button className={`${button} bg-sunk`}>Delete</button>
        </form>
        <details className="group min-w-full">
          <summary
            className={`${button} inline-flex cursor-pointer list-none items-center bg-sunk group-open:hidden`}
          >
            Edit
          </summary>
          <form action={changeLearning.bind(null, id)} className="mt-1 flex flex-col gap-2">
            <input
              name="statement"
              defaultValue={statement}
              required
              aria-label="Learning"
              className={field}
            />
            <input
              name="terms"
              defaultValue={terms.join(", ")}
              required
              aria-label="Words to look for, separated by commas"
              className={field}
            />
            <button className={`${button} self-start bg-proof text-white`}>Save</button>
          </form>
        </details>
      </div>
    </li>
  )
}

function Group({ title, learnings }: { title: string; learnings: Learning[] }) {
  if (!learnings.length) return null
  return (
    <section>
      <h2 className="mb-2.5 px-0.5 text-[13px] font-medium text-muted">{title}</h2>
      <ul className="flex flex-col gap-2">
        {learnings.map((learning) => (
          <LearningCard key={learning.id} learning={learning} />
        ))}
      </ul>
    </section>
  )
}

/** Everything Provenfit has learned or proposed to learn, each with what the user said that led to it. */
export default async function Memory() {
  await connection()
  const learnings = await listLearnings()
  const of = (wanted: (learning: Learning) => boolean) => learnings.filter(wanted)

  return (
    <div className="flex h-dvh gap-2.5 p-2.5 text-sm">
      <Rail current="memory" />
      <main className="flex min-w-0 flex-1 flex-col rounded-pane bg-pane shadow-raised">
        <header className="flex h-19 flex-none items-center border-b border-line px-7">
          <h1 className="text-lg font-semibold tracking-tight">Memory</h1>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-7">
          <div className="mx-auto flex max-w-140 flex-col gap-6">
            {learnings.length === 0 && <p className="text-muted">Nothing learned yet</p>}
            <Group title="Waiting for you" learnings={of((one) => one.state === "proposed")} />
            <Group
              title="In use"
              learnings={of((one) => one.state === "approved" && one.enabled)}
            />
            <Group
              title="Switched off"
              learnings={of((one) => one.state === "approved" && !one.enabled)}
            />
            <Group title="Declined" learnings={of((one) => one.state === "declined")} />
          </div>
        </div>
      </main>
    </div>
  )
}
