"use client"

import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from "d3-force"
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react"

import type { Connection, ShownNode } from "@/lib/knowledge/map"
import { cn } from "@/lib/utils"

import { useOpened } from "./map-list"

type Drawable = Pick<ShownNode, "key" | "name" | "cluster" | "facts" | "proven">
type Box = { x: number; y: number; w: number; h: number }
type Placed = Drawable & SimulationNodeDatum & { x: number; y: number; r: number }

const fontSize = 11
const textWidth = (text: string, size = fontSize) => text.length * size * 0.56
const radius = (facts: number) => 3 + Math.sqrt(facts) * 1.3

// Evergreen means proven, and amber and grey mean open and missing, which a node never is.
const tone = (node: Drawable) => (node.proven ? "fill-proof" : "fill-foreground")

function fit(points: { x: number; y: number }[], pad: number): Box {
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  const x = Math.min(...xs) - pad
  const y = Math.min(...ys) - pad
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y }
}

/**
 * Places every node once, with no animation: each cluster is pulled toward an anchor of its own so clusters are
 * told apart, shared facts pull nodes together, and nodes and their labels push apart. The tuning was chosen by
 * looking at pictures of a profile shaped like a real one.
 */
function layout(nodes: Drawable[], connections: Connection[]) {
  const clusters = [...new Set(nodes.map((node) => node.cluster))]
  // Projects and roles join tools in every other cluster, so they sit in the middle with the rest around them.
  const around = clusters.filter((cluster) => cluster !== "Projects" && cluster !== "Roles")
  const anchors = new Map<string, { x: number; y: number }>([
    ["Projects", { x: -90, y: 10 }],
    ["Roles", { x: 250, y: 20 }],
  ])
  around.forEach((cluster, i) => {
    const angle = (i / around.length) * 2 * Math.PI - Math.PI / 2
    anchors.set(cluster, { x: Math.cos(angle) * 640, y: Math.sin(angle) * 300 })
  })
  const anchor = (node: Drawable) => anchors.get(node.cluster)!
  const placed: Placed[] = nodes.map((node) => ({
    ...node,
    r: radius(node.facts),
    ...anchor(node),
  }))
  forceSimulation(placed)
    .force(
      "link",
      forceLink<Placed, { source: string; target: string; facts: number }>(
        connections.map((link) => ({ ...link })),
      )
        .id((node) => node.key)
        .distance(90)
        .strength((link) => 0.005 * link.facts),
    )
    .force("charge", forceManyBody<Placed>().strength(-12))
    .force(
      "collide",
      forceCollide<Placed>((node) => Math.max(node.r + 6, textWidth(node.name) / 2 + 4)).iterations(
        3,
      ),
    )
    .force("x", forceX<Placed>((node) => anchor(node).x).strength(0.3))
    .force("y", forceY<Placed>((node) => anchor(node).y).strength(0.4))
    .stop()
    .tick(500)

  const byKey = new Map(placed.map((node) => [node.key, node]))
  const lines = connections.map((link) => {
    const a = byKey.get(link.source)!
    const b = byKey.get(link.target)!
    return { key: `${link.source} ${link.target}`, d: `M${a.x},${a.y}L${b.x},${b.y}` }
  })
  const labels = clusters.map((cluster) => {
    const members = placed.filter((node) => node.cluster === cluster)
    const x = members.reduce((sum, node) => sum + node.x, 0) / members.length
    const top = Math.min(...members.map((node) => node.y - node.r))
    return { name: cluster, x, y: top - 12 }
  })
  const ends = placed.flatMap((node) => [
    { x: node.x - textWidth(node.name) / 2, y: node.y - node.r },
    { x: node.x + textWidth(node.name) / 2, y: node.y + node.r + fontSize + 4 },
  ])
  return { placed, lines, labels, box: fit([...ends, ...labels], 24) }
}

/**
 * The profile map in one SVG. Wheel zooms around the pointer and a drag pans, both by moving the viewBox. A
 * click that did not drag opens the node under it in the list, which is how a keyboard reaches each node too.
 */
export function MapDrawing({
  nodes,
  connections,
}: {
  nodes: Drawable[]
  connections: Connection[]
}) {
  const drawn = useMemo(() => layout(nodes, connections), [nodes, connections])
  const [view, setView] = useState<Box>(drawn.box)
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const { reveal } = useOpened()

  const toSvg = (clientX: number, clientY: number) => {
    const point = new DOMPoint(clientX, clientY).matrixTransform(
      svg.current!.getScreenCTM()!.inverse(),
    )
    return { x: point.x, y: point.y }
  }

  useEffect(() => {
    const element = svg.current!
    // React's wheel listener is passive, and the page must not scroll while the map zooms.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
        element.getScreenCTM()!.inverse(),
      )
      const k = event.deltaY > 0 ? 1.15 : 1 / 1.15
      setView((box) => ({
        x: point.x - (point.x - box.x) * k,
        y: point.y - (point.y - box.y) * k,
        w: box.w * k,
        h: box.h * k,
      }))
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => element.removeEventListener("wheel", onWheel)
  }, [])

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { ...toSvg(event.clientX, event.clientY), moved: false }
  }
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!drag.current) return
    const now = toSvg(event.clientX, event.clientY)
    const start = drag.current
    if (Math.hypot(now.x - start.x, now.y - start.y) < 2) return
    start.moved = true
    setView((box) => ({ ...box, x: box.x - (now.x - start.x), y: box.y - (now.y - start.y) }))
  }
  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const pressed = drag.current
    drag.current = null
    if (!pressed || pressed.moved) return
    const at = toSvg(event.clientX, event.clientY)
    // Pointer capture sends every event to the SVG, so the node is found by where the click landed: on its dot
    // or on its label.
    const hit = drawn.placed.find(
      (node) =>
        Math.hypot(at.x - node.x, at.y - node.y) <= node.r + 4 ||
        (Math.abs(at.x - node.x) <= textWidth(node.name) / 2 &&
          at.y >= node.y + node.r &&
          at.y <= node.y + node.r + fontSize + 4),
    )
    if (hit) reveal(hit.key)
  }

  return (
    <svg
      ref={svg}
      role="img"
      aria-label="Profile map"
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      className="h-155 w-full cursor-grab touch-none select-none active:cursor-grabbing"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <g fill="none" className="stroke-muted-foreground" strokeWidth={0.6} strokeOpacity={0.16}>
        {drawn.lines.map(({ key, d }) => (
          <path key={key} d={d} />
        ))}
      </g>
      {drawn.placed.map((node) => (
        <g key={node.key} className={cn("cursor-pointer", tone(node))}>
          <circle cx={node.x} cy={node.y} r={node.r} />
          <text
            x={node.x}
            y={node.y + node.r + fontSize + 1}
            textAnchor="middle"
            fontSize={fontSize}
            strokeWidth={3}
            className={cn("stroke-card [paint-order:stroke]", node.proven && "font-medium")}
          >
            {node.name}
          </text>
        </g>
      ))}
      {drawn.labels.map((cluster) => (
        <text
          key={cluster.name}
          x={cluster.x}
          y={cluster.y}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={13}
          strokeWidth={4}
          className="fill-muted-foreground stroke-card font-semibold [paint-order:stroke]"
        >
          {cluster.name}
        </text>
      ))}
    </svg>
  )
}
