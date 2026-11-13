import { z } from "zod"

import { getSetting, setSetting, setupSteps } from "@/lib/settings"

import { defineTool } from "./define"
import { notify } from "./notify"

export const saveSettings = defineTool({
  name: "save_settings",
  description:
    "Save what the user just decided: the daily budget in dollars, how many days a job stays listed, the ntfy topic address, or the getting-started steps they turned down.",
  input: z.object({
    dailyBudgetUsd: z.number().min(0.1).max(1000).optional(),
    jobAgeLimitDays: z.number().int().min(1).max(365).optional(),
    pushUrl: z.url({ protocol: /^https?$/ }).optional(),
    skipped: z.array(z.enum(setupSteps)).optional(),
  }),
  output: z.object({
    saved: z.array(z.string()),
    /** Whether the test notification was accepted, when a topic address was saved. */
    notified: z.boolean().optional(),
  }),
  run: async ({ dailyBudgetUsd, jobAgeLimitDays, pushUrl, skipped }) => {
    const saved: string[] = []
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
    if (pushUrl === undefined) return { saved }
    await setSetting("pushUrl", pushUrl)
    saved.push("pushUrl")
    // One notification at once, so the user sees on their phone that the address works.
    const { sent } = await notify.run({ title: "Provenfit", message: "Notifications are set up." })
    return { saved, notified: sent }
  },
})
