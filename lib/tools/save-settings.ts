import { z } from "zod"

import { saveWorkPlace } from "@/lib/jobs/apply"
import { changeAgeLimit } from "@/lib/jobs/matches"

import { changeLinks, getSetting, setSetting, setupSteps } from "@/lib/settings"
import { linkKinds } from "@/lib/settings/links"
import { workPlace as workPlaceShape } from "@/lib/settings/work-place"

import { defineTool } from "./define"
import { notify } from "./notify"

export const saveSettings = defineTool({
  name: "save_settings",
  description:
    "Save what the user just decided: the daily budget in dollars, how many days a job stays listed, the ntfy address, where they can work, the getting-started steps they turned down, or a change to their links.",
  input: z.object({
    dailyBudgetUsd: z.number().min(0.1).max(1000).optional(),
    jobAgeLimitDays: z.number().int().min(1).max(365).optional(),
    pushUrl: z.url({ protocol: /^https?$/ }).optional(),
    skipped: z.array(z.enum(setupSteps)).optional(),
    workPlace: workPlaceShape.optional(),
    links: z
      .array(
        z.object({
          url: z.string().min(1),
          kind: z.enum(linkKinds).optional(),
          onResume: z.boolean().optional(),
          remove: z.boolean().optional(),
        }),
      )
      .optional(),
  }),
  output: z.object({
    saved: z.array(z.string()),
    notified: z.boolean().optional(),
    links: z
      .object({
        added: z.array(z.string()),
        changed: z.array(z.string()),
        removed: z.array(z.string()),
        refused: z.array(z.string()),
      })
      .optional(),
  }),
  run: async ({ dailyBudgetUsd, jobAgeLimitDays, pushUrl, skipped, links, workPlace }) => {
    const saved: string[] = []
    if (workPlace) {
      await saveWorkPlace(workPlace)
      saved.push("workPlace")
    }
    const changed = links?.length ? await changeLinks(links) : undefined
    if (changed) saved.push("links")
    if (dailyBudgetUsd !== undefined) {
      await setSetting("dailyBudgetUsd", dailyBudgetUsd)
      saved.push("dailyBudgetUsd")
    }
    if (jobAgeLimitDays !== undefined) {
      await changeAgeLimit(jobAgeLimitDays)
      saved.push("jobAgeLimitDays")
    }
    if (skipped?.length) {
      const before = (await getSetting("setupSkipped")) ?? []
      await setSetting("setupSkipped", [...new Set([...before, ...skipped])])
      saved.push("skipped")
    }
    if (pushUrl === undefined) return { saved, ...(changed && { links: changed }) }
    await setSetting("pushUrl", pushUrl)
    saved.push("pushUrl")
    const { sent } = await notify.run({ title: "Provenfit", message: "Notifications are set up." })
    return { saved, notified: sent, ...(changed && { links: changed }) }
  },
})
