"use client"

import { ChevronDownIcon } from "lucide-react"
import { createContext, useContext, useState, type ReactNode } from "react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { NodeCard as Card, ShownNode } from "@/lib/knowledge/map"
import { cn } from "@/lib/utils"

import { HideButton, NodeCard } from "./node-card"

type Opened = {
  node: string | null
  clusters: string[]
  toggleNode: (key: string) => void
  toggleCluster: (cluster: string) => void
  /** Opens a node clicked in the drawing, with its group, and brings its row into view. */
  reveal: (key: string) => void
}

const OpenedContext = createContext<Opened | null>(null)

/** What the drawing and the list share: which node is open, and which groups. */
export function useOpened() {
  const opened = useContext(OpenedContext)
  if (!opened) throw new Error("The map must be inside MapOpened.")
  return opened
}

const rowId = (key: string) => `node-${key}`

/** Holds which node and groups are open, so a node clicked in the drawing opens in the list under it. */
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
          // Once the group has opened, its row is there to scroll to.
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

function Cluster({
  name,
  nodes,
  cards,
}: {
  name: string
  nodes: ShownNode[]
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
        <span className="text-[13px] text-muted-foreground tabular-nums">{nodes.length}</span>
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
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The map's nodes as a list, one collapsed group per cluster and the hidden ones last. It is how a keyboard or
 * a screen reader reaches every node the drawing shows, and each node opens in place.
 */
export function MapList({ nodes, cards }: { nodes: ShownNode[]; cards: Card[] }) {
  const byKey = new Map(cards.map((card) => [card.key, card]))
  const shown = nodes.filter((node) => !node.hidden)
  const clusters = [...new Set(shown.map((node) => node.cluster))]
  const hidden = nodes.filter((node) => node.hidden)
  return (
    <div className="rounded-card bg-card shadow-card">
      {clusters.map((cluster) => (
        <Cluster
          key={cluster}
          name={cluster}
          nodes={shown.filter((node) => node.cluster === cluster)}
          cards={byKey}
        />
      ))}
      {hidden.length > 0 && <Cluster name="Hidden" nodes={hidden} cards={byKey} />}
    </div>
  )
}
