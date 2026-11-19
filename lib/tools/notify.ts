import { z } from "zod"

import { getSetting } from "@/lib/settings"

import { defineTool } from "./define"

const timeoutMs = 10_000
const localApp = "http://localhost:7586"

export const notify = defineTool({
  name: "notify",
  description:
    "Send a short push notification to the user's phone or desktop through the ntfy topic they set up. Does nothing when they have not set one up.",
  input: z.object({
    title: z.string().min(1).max(100),
    message: z.string().min(1).max(500),
    path: z.string().startsWith("/").max(200).optional(),
  }),
  output: z.object({ sent: z.boolean() }),
  run: async ({ title, message, path }) => {
    const topic = await getSetting("pushUrl")
    if (!topic) return { sent: false }
    const plain = /^[\x20-\x7e]*$/.test(title)
    const response = await fetch(topic, {
      method: "POST",
      body: message,
      headers: {
        Title: plain ? title : `=?UTF-8?B?${Buffer.from(title).toString("base64")}?=`,
        Click: localApp + (path ?? ""),
      },
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => null)
    return { sent: response?.ok ?? false }
  },
})
