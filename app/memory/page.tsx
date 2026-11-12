import { connection } from "next/server"

import { decideProposal, removeLearning, switchLearning } from "@/app/actions"
import { LearningForm } from "@/components/memory/learning-form"
import { Group, Page } from "@/components/shell/page"
import { Submit } from "@/components/submit"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { listLearnings, type Learning } from "@/lib/learning/learnings"

export const metadata = { title: "Memory · Provenfit" }

const directions = { avoid: "Ranks lower", prefer: "Ranks higher" }

function LearningCard({ learning }: { learning: Learning }) {
  const { id, statement, direction, terms, state, enabled, reason } = learning
  return (
    <li className="rounded-card bg-card p-5 shadow-card">
      <div className="flex items-center gap-2.5">
        <h3 className="min-w-0 flex-1 text-sm font-medium">{statement}</h3>
        <Badge variant="secondary">{directions[direction]}</Badge>
      </div>
      <p className="mt-0.5 text-[13px] text-muted-foreground">{terms.join(", ")}</p>
      {reason && <p className="mt-2 text-[13px]">You said: {reason}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {state === "proposed" && (
          <>
            <form action={decideProposal.bind(null, id, true)}>
              <Submit size="sm">Accept</Submit>
            </form>
            <form action={decideProposal.bind(null, id, false)}>
              <Button type="submit" size="sm" variant="secondary">
                Decline
              </Button>
            </form>
          </>
        )}
        {state === "approved" && (
          <form action={switchLearning.bind(null, id, !enabled)}>
            <Button type="submit" size="sm" variant="secondary">
              {enabled ? "Switch off" : "Switch on"}
            </Button>
          </form>
        )}
        <form action={removeLearning.bind(null, id)}>
          <Button type="submit" size="sm" variant="secondary">
            Delete
          </Button>
        </form>
        <Collapsible className="contents">
          <CollapsibleTrigger
            render={<Button variant="secondary" size="sm" className="data-panel-open:hidden" />}
          >
            Edit
          </CollapsibleTrigger>
          <CollapsibleContent className="min-w-full pt-1">
            <LearningForm id={id} statement={statement} terms={terms} />
          </CollapsibleContent>
        </Collapsible>
      </div>
    </li>
  )
}

function Learnings({ title, learnings }: { title: string; learnings: Learning[] }) {
  if (!learnings.length) return null
  return (
    <Group title={title}>
      <ul className="flex flex-col gap-2.5">
        {learnings.map((learning) => (
          <LearningCard key={learning.id} learning={learning} />
        ))}
      </ul>
    </Group>
  )
}

/** Everything Provenfit has learned or proposed to learn, each with what the user said that led to it. */
export default async function Memory() {
  await connection()
  const learnings = await listLearnings()
  const of = (wanted: (learning: Learning) => boolean) => learnings.filter(wanted)

  return (
    <Page current="memory" title="Memory">
      {learnings.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nothing learned yet</EmptyTitle>
            <EmptyDescription>
              When you say why a job is not a fit, Provenfit proposes what to learn from it here.
              Nothing is used until you accept it.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <Learnings title="Waiting for you" learnings={of((one) => one.state === "proposed")} />
      <Learnings title="In use" learnings={of((one) => one.state === "approved" && one.enabled)} />
      <Learnings
        title="Switched off"
        learnings={of((one) => one.state === "approved" && !one.enabled)}
      />
      <Learnings title="Declined" learnings={of((one) => one.state === "declined")} />
    </Page>
  )
}
