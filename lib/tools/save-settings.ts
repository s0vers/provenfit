import { z } from "zod"

import { changeLinks, getSetting, setSetting, setupSteps } from "@/lib/settings"
import { linkKinds } from "@/lib/settings/links"

import { defineTool } from "./define"
import { notify } from "./notify"

export const saveSettings = defineTool({
  name: "save_settings",
  description:
    "Save what the user just decided: the daily budget in dollars, how many days a job stays listed, the ntfy topic address, the getting-started steps they turned down, or a change to the user's own links.",
  input: z.object({
    dailyBudgetUsd: z.number().min(0.1).max(1000).optional(),
    jobAgeLimitDays: z.number().int().min(1).max(365).optional(),
    pushUrl: z.url({ protocol: /^https?$/ }).optional(),
    skipped: z.array(z.enum(setupSteps)).optional(),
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
    /** Whether the test notification was accepted, when a topic address was saved. */
    notified: z.boolean().optional(),
    /** The links each change reached, and the ones refused: a new one that is not a link, or GitHub for a page. */
    links: z
      .object({
        added: z.array(z.string()),
        changed: z.array(z.string()),
        removed: z.array(z.string()),
        refused: z.array(z.string()),
      })
      .optional(),
  }),
  run: async ({ dailyBudgetUsd, jobAgeLimitDays, pushUrl, skipped, links }) => {
    const saved: string[] = []
    const changed = links?.length ? await changeLinks(links) : undefined
    if (changed) saved.push("links")
    if (dailyBudgetUsd !== undefined) {
      await setSetting("dailyBudgetUsd", dailyBudgetUsd)
      saved.push("dailyBudgetUsd")
    }
    if (jobAgeLimitDays !== undefined) {
      await setSetting("jobAgeLimitDays", jobAgeLimitDays)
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
    // One notification at once, so the user sees on their phone that the address works.
    const { sent } = await notify.run({ title: "Provenfit", message: "Notifications are set up." })
    return { saved, notified: sent, ...(changed && { links: changed }) }
  },
})
