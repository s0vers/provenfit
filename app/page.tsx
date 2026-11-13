import { headers } from "next/headers"
import { connection } from "next/server"

import { Connect } from "@/components/conversation/connect"
import { Conversation } from "@/components/conversation/conversation"
import { Page } from "@/components/shell/page"
import { Today } from "@/components/shell/today"
import { settingsForBrowser } from "@/lib/settings"
import { generalThread, messagesIn } from "@/lib/threads"
import { runningTask } from "@/lib/worker/tasks"

export default async function Home() {
  // Everything here reads the database, so nothing can be rendered when the image is built.
  await connection()
  // Nothing works without a model, so a first visit opens the conversation on connecting one.
  const settings = await settingsForBrowser()
  if (!settings.provider)
    return (
      <Page current="chat" title="Chat" fill>
        <Connect settings={settings} />
      </Page>
    )
  const thread = await generalThread()
  const [messages, running] = await Promise.all([messagesIn(thread), runningTask(thread)])

  // The address the browser used, so links to written PDFs work however the app is reached.
  const asked = await headers()
  const origin = `${asked.get("x-forwarded-proto") ?? "http"}://${asked.get("host") ?? "localhost:7586"}`

  return (
    <Page current="chat" title="Chat" fill aside={<Today />}>
      <Conversation messages={messages} running={running} origin={origin} />
    </Page>
  )
}
