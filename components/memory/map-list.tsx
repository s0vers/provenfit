"use client"

import { ChevronDownIcon } from "lucide-react"
import { createContext, useContext, useState, type ReactNode } from "react"

import { GapQuestion } from "@/components/shell/gap-question"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { NodeCard as Card, ShownNode } from "@/lib/knowledge/map"
import type { GapNode } from "@/lib/learning/questions"
import { cn } from "@/lib/utils"

import { HideButton, NodeCard } from "./node-card"

type Opened = {
  node: string | null
  clusters: string[]
  toggleNode: (key: string) => void
  toggleCluster: (cluster: string) => void
  reveal: (key: string) => void
}

const OpenedContext = createContext<Opened | null>(null)

export function useOpened() {
  const opened = useContext(OpenedContext)
  if (!opened) throw new Error("The map must be inside MapOpened.")
  return opened
}

const rowId = (key: string) => `node-${key}`

export function MapOpened({
  clusterOf,
  children,
}: {
  clusterOf: Record<string, string>
  children: ReactNode
}) {
  const [node, setNode] = useState<string | null>(null)
  const [clusters, setClusters] = useState<string[]>([])
  const toggle = (list: string[], one: string) =>
    list.includes(one) ? list.filter((other) => other !== one) : [...list, one]
  return (
    <OpenedContext.Provider
      value={{
        node,
        clusters,
        toggleNode: (key) => setNode((open) => (open === key ? null : key)),
        toggleCluster: (cluster) => setClusters((open) => toggle(open, cluster)),
        reveal: (key) => {
          setNode(key)
          setClusters((open) => (open.includes(clusterOf[key]) ? open : [...open, clusterOf[key]]))
          requestAnimationFrame(() =>
            document.getElementById(rowId(key))?.scrollIntoView({ block: "center" }),
          )
        },
      }}
    >
      {children}
    </OpenedContext.Provider>
  )
}

function NodeRow({ node, card }: { node: ShownNode; card: Card }) {
  const { node: open, toggleNode } = useOpened()
  const expanded = open === node.key
  return (
    <li id={rowId(node.key)} className="border-b last:border-b-0">
      <div className={cn("flex items-center gap-2", node.hidden && "pr-5")}>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => toggleNode(node.key)}
          className="flex min-w-0 flex-1 flex-col px-5 py-2.5 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className={cn("text-sm font-medium", node.proven && "text-proof")}>
            {node.name}
          </span>
          {!expanded && (
            <span className="w-full truncate text-[13px] text-muted-foreground">{node.gist}</span>
          )}
        </button>
        {node.hidden && !expanded && <HideButton nodeKey={node.key} hidden />}
      </div>
      {expanded && (
        <div className="px-5 pb-4">
          <NodeCard result={{ kind: "map_node", ...card }} framed={false} />
        </div>
      )}
    </li>
  )
}

function GapRow({ gap }: { gap: GapNode }) {
  const { node: open, toggleNode } = useOpened()
  const expanded = open === gap.key
  return (
    <li id={rowId(gap.key)} className="border-b last:border-b-0">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => toggleNode(gap.key)}
        className="flex w-full min-w-0 flex-col px-5 py-2.5 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="text-sm font-medium text-open-ink">{gap.name}</span>
        {!expanded && (
          <span className="w-full truncate text-[13px] text-muted-foreground">
            {gap.questions[0].question}
          </span>
        )}
      </button>
      {expanded && (
        <section aria-label={gap.name} className="px-5 pb-4">
          <ul className="flex flex-col gap-3">
            {gap.questions.map((question) => (
              <GapQuestion key={question.id} question={question} framed={false} />
            ))}
          </ul>
        </section>
      )}
    </li>
  )
}

function Cluster({
  name,
  nodes,
  gaps = [],
  cards,
}: {
  name: string
  nodes: ShownNode[]
  gaps?: GapNode[]
  cards: Map<string, Card>
}) {
  const { clusters, toggleCluster } = useOpened()
  return (
    <Collapsible
      open={clusters.includes(name)}
      onOpenChange={() => toggleCluster(name)}
      className="border-b last:border-b-0"
    >
      <CollapsibleTrigger className="group flex w-full items-center gap-3 px-5 py-3 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <span className="min-w-0 flex-1 text-sm font-medium">{name}</span>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {nodes.length + gaps.length}
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className="size-4 text-muted-foreground group-data-panel-open:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="border-t">
          {nodes.map((node) => (
            <NodeRow key={node.key} node={node} card={cards.get(node.key)!} />
          ))}
          {gaps.map((gap) => (
            <GapRow key={gap.key} gap={gap} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function MapList({
  nodes,
  gaps,
  cards,
}: {
  nodes: ShownNode[]
  gaps: GapNode[]
  cards: Card[]
}) {
  const byKey = new Map(cards.map((card) => [card.key, card]))
  const shown = nodes.filter((node) => !node.hidden)
  const clusters = [...new Set([...shown, ...gaps].map((node) => node.cluster))]
  const hidden = nodes.filter((node) => node.hidden)
  return (
    <div className="rounded-card bg-card shadow-card">
      {clusters.map((cluster) => (
        <Cluster
          key={cluster}
          name={cluster}
          nodes={shown.filter((node) => node.cluster === cluster)}
          gaps={gaps.filter((gap) => gap.cluster === cluster)}
          cards={byKey}
        />
      ))}
      {hidden.length > 0 && <Cluster name="Hidden" nodes={hidden} cards={byKey} />}
    </div>
  )
}
