import { redirect } from "next/navigation"
import { connection } from "next/server"

import { Conversation } from "@/components/conversation/conversation"
import { Rail } from "@/components/shell/rail"
import { Today } from "@/components/shell/today"
import { getSetting } from "@/lib/settings"
import { generalThread, messagesIn } from "@/lib/threads"
import { runningTask } from "@/lib/worker/tasks"

export default async function Home() {
  // Everything here reads the database, so nothing can be rendered when the image is built.
  await connection()
  // Nothing works without a provider, so a first visit starts in settings.
  if (!(await getSetting("provider"))) redirect("/settings")
  const thread = await generalThread()
  const [messages, running] = await Promise.all([messagesIn(thread), runningTask(thread)])

  return (
    <div className="flex h-dvh gap-2.5 p-2.5 text-sm">
      <Rail current="chat" />
      <main className="flex min-w-0 flex-1 flex-col rounded-pane bg-pane shadow-raised">
        <header className="flex h-19 flex-none items-center border-b border-line px-7">
          <h1 className="text-lg font-semibold tracking-tight">Chat</h1>
        </header>
        <Conversation messages={messages} running={running} />
      </main>
      <Today />
    </div>
  )
}
