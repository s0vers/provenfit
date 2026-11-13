import { headers } from "next/headers"
import { connection } from "next/server"

import { Conversation } from "@/components/conversation/conversation"
import { Page } from "@/components/shell/page"
import { Today } from "@/components/shell/today"
import { getSetting } from "@/lib/settings"
import { generalThread, messagesIn } from "@/lib/threads"
import { openingOnce, welcomeConnected } from "@/lib/threads/setup"
import { lastFailure, runningTask, turnsSpent } from "@/lib/worker/tasks"

export default async function Home() {
  // Everything here reads the database, so nothing can be rendered when the image is built.
  await connection()
  const thread = await generalThread()
  // Nothing works without a model, so a first visit opens the conversation on the agent asking for one.
  const provider = await getSetting("provider")
  const connected = provider !== null
  if (!connected) await openingOnce(thread)
  // Connected with nothing said yet, as after the conversation is cleared: the agent still speaks first.
  else if (provider) await welcomeConnected(thread, provider)
  const [messages, running, spent] = await Promise.all([
    messagesIn(thread),
    runningTask(thread),
    turnsSpent(thread),
  ])
  const failed = running ? null : await lastFailure(thread)

  // The address the browser used, so links to written PDFs work however the app is reached.
  const asked = await headers()
  const origin = `${asked.get("x-forwarded-proto") ?? "http"}://${asked.get("host") ?? "localhost:7586"}`

  return (
    <Page current="chat" title="Chat" fill aside={<Today />}>
      <Conversation
        messages={messages}
        running={running}
        failed={failed}
        spent={spent}
        github={(await getSetting("githubLogin")) !== null}
        connected={connected}
        origin={origin}
      />
    </Page>
  )
}
