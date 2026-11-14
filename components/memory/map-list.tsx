"use client"

import { ChevronDownIcon } from "lucide-react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { ShownNode } from "@/lib/knowledge/map"

function NodeRow({ node }: { node: ShownNode }) {
  return (
    <li className="border-b px-5 py-2.5 last:border-b-0">
      <div className="text-sm font-medium">{node.name}</div>
      <div className="truncate text-[13px] text-muted-foreground">{node.gist}</div>
    </li>
  )
}

function Cluster({ name, nodes }: { name: string; nodes: ShownNode[] }) {
  return (
    <Collapsible className="border-b last:border-b-0">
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
            <NodeRow key={node.key} node={node} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The map's nodes as a list, one collapsed group per cluster and the hidden ones last. It is how a keyboard or
 * a screen reader reaches every node the drawing shows.
 */
export function MapList({ nodes }: { nodes: ShownNode[] }) {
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
        />
      ))}
      {hidden.length > 0 && <Cluster name="Hidden" nodes={hidden} />}
    </div>
  )
}
