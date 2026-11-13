import { PlusIcon } from "lucide-react"
import { headers } from "next/headers"

import { ButtonLink } from "@/components/button-link"
import { ChatName } from "@/components/conversation/chat-name"

import { Conversation } from "@/components/conversation/conversation"
import { DeleteChat } from "@/components/conversation/delete-chat"
import { Chats } from "@/components/shell/chats"
import { ChatsSheet } from "@/components/shell/chats-sheet"
import { Page } from "@/components/shell/page"
import { Today } from "@/components/shell/today"
import { getSetting } from "@/lib/settings"
import { messagesIn, type Chat } from "@/lib/threads"
import { greeting } from "@/lib/threads/setup"
import { lastFailure, runningTask, turnsSpent } from "@/lib/worker/tasks"

/**
 * One chat with the Today panel beside it, or a new chat when `chat` is null. A new chat stores nothing until
 * its first message, so it reads no thread and shows the greeting that is due, if any.
 */
export async function ChatScreen({ chat }: { chat: Chat | null }) {
  const id = chat?.id ?? null
  const [messages, running, spent, opening, provider, github] = await Promise.all([
    id ? messagesIn(id) : [],
    id ? runningTask(id) : null,
    id ? turnsSpent(id) : [],
    id ? null : greeting(),
    getSetting("provider"),
    getSetting("githubLogin"),
  ])
  const failed = id && !running ? await lastFailure(id) : null

  // The address the browser used, so links to written PDFs work however the app is reached.
  const asked = await headers()
  const origin = `${asked.get("x-forwarded-proto") ?? "http"}://${asked.get("host") ?? "localhost:7586"}`

  return (
    <Page
      current="chat"
      title={chat ? <ChatName chat={chat.id} label={chat.label || "Chat"} /> : "New chat"}
      actions={
        <>
          <ChatsSheet>
            <Chats current={id} />
          </ChatsSheet>
          {chat && (
            <>
              <ButtonLink href="/" variant="secondary" size="sm">
                <PlusIcon />
                New chat
              </ButtonLink>
              <DeleteChat chat={chat.id} label={chat.label || "Chat"} />
            </>
          )}
        </>
      }
      fill
      aside={<Today chat={id} />}
    >
      <Conversation
        // A chat's task, progress and failure belong to it, so another chat starts from nothing.
        key={id ?? "new"}
        chat={id}
        greeting={opening}
        messages={messages}
        running={running}
        failed={failed}
        spent={spent}
        github={github !== null}
        connected={provider !== null}
        origin={origin}
      />
    </Page>
  )
}
