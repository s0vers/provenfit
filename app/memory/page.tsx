import { connection } from "next/server"

import { decideProposal, removeLearning, switchLearning } from "@/app/actions"
import { LearningForm } from "@/components/memory/learning-form"
import { MapDrawing } from "@/components/memory/map-drawing"
import { MapList, MapOpened } from "@/components/memory/map-list"
import { GapQuestion } from "@/components/shell/gap-question"
import { questionsShown } from "@/components/shell/needs-you"
import { Group, Page } from "@/components/shell/page"
import { Submit } from "@/components/submit"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { readMemory, refreshMap } from "@/lib/knowledge/map"
import { listLearnings, type Learning } from "@/lib/learning/learnings"
import { gapNodes, openQuestions } from "@/lib/learning/questions"

export const metadata = { title: "Memory · Provenfit" }

const directions = { avoid: "Ranks lower", prefer: "Ranks higher" }

function LearningCard({ learning }: { learning: Learning }) {
  const { id, kind, statement, direction, terms, facts, state, enabled, reason } = learning
  return (
    <li className="rounded-card bg-card p-5 shadow-card">
      <div className="flex items-center gap-2.5">
        <h3 className="min-w-0 flex-1 text-sm font-medium">{statement}</h3>
        <Badge variant="secondary">
          {kind === "retrieval" ? "Offered first" : directions[direction]}
        </Badge>
      </div>
      <p className="mt-0.5 text-[13px] text-muted-foreground">{terms.join(", ")}</p>
      {facts.map((fact) => (
        <p key={fact} className="mt-2 text-[13px]">
          Fact: {fact}
        </p>
      ))}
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

export default async function Memory() {
  await connection()
  await refreshMap()
  const [{ map, cards }, gaps, learnings] = await Promise.all([
    readMemory(),
    gapNodes(),
    listLearnings(),
  ])
  const questions = await openQuestions(
    questionsShown,
    gaps.flatMap((gap) => gap.questions.map((question) => question.id)),
  )
  const drawn = [
    ...map.nodes.filter((node) => !node.hidden),
    ...gaps.map(({ key, name, cluster }) => ({
      key,
      name,
      cluster,
      facts: 0,
      proven: false,
      gap: true,
    })),
  ]
  const of = (wanted: (learning: Learning) => boolean) => learnings.filter(wanted)

  return (
    <MapOpened clusterOf={Object.fromEntries(drawn.map((node) => [node.key, node.cluster]))}>
      <Page
        current="memory"
        title="Memory"
        wide
        bleed={
          drawn.length > 0 && (
            <MapDrawing
              key={`${drawn.map((node) => node.key).join(" ")} ${map.connections.length}`}
              nodes={drawn}
              connections={map.connections}
            />
          )
        }
      >
        {questions.length > 0 && (
          <Group title="Needs you">
            <ul className="flex flex-col gap-2">
              {questions.map((question) => (
                <GapQuestion key={question.id} question={question} />
              ))}
            </ul>
          </Group>
        )}
        {map.nodes.length + gaps.length ? (
          <MapList nodes={map.nodes} gaps={gaps} cards={cards} />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Nothing known yet</EmptyTitle>
              <EmptyDescription>
                What Provenfit knows about you shows here once you add a resume, your GitHub or a
                fact.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {learnings.length === 0 && (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Nothing learned yet</EmptyTitle>
              <EmptyDescription>
                When you say why a job is not a fit, or your reviews keep proving something with the
                same fact, Provenfit proposes what to learn from it here. Nothing is used until you
                accept it.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        <Learnings title="Waiting for you" learnings={of((one) => one.state === "proposed")} />
        <Learnings
          title="In use"
          learnings={of((one) => one.state === "approved" && one.enabled)}
        />
        <Learnings
          title="Switched off"
          learnings={of((one) => one.state === "approved" && !one.enabled)}
        />
        <Learnings title="Declined" learnings={of((one) => one.state === "declined")} />
      </Page>
    </MapOpened>
  )
}
