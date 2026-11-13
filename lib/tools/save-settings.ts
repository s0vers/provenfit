import { z } from "zod"

import { getSetting, setSetting, setupSteps } from "@/lib/settings"

import { defineTool } from "./define"
import { notify } from "./notify"

export const saveSettings = defineTool({
  name: "save_settings",
  description:
    "Save what the user decided while getting started: the dollars a day Provenfit may spend on its own, the ntfy topic address for notifications, or the getting-started steps they turned down. Give only what they just decided.",
  input: z.object({
    dailyBudgetUsd: z.number().min(0.1).max(1000).optional(),
    pushUrl: z.url({ protocol: /^https?$/ }).optional(),
    skipped: z.array(z.enum(setupSteps)).optional(),
  }),
  output: z.object({
    saved: z.array(z.string()),
    /** Whether the test notification was accepted, when a topic address was saved. */
    notified: z.boolean().optional(),
  }),
  run: async ({ dailyBudgetUsd, pushUrl, skipped }) => {
    const saved: string[] = []
    if (dailyBudgetUsd !== undefined) {
      await setSetting("dailyBudgetUsd", dailyBudgetUsd)
      saved.push("dailyBudgetUsd")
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
