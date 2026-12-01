import { PlusIcon } from "lucide-react"
import { headers } from "next/headers"

import { ButtonLink } from "@/components/button-link"
import { ChatName } from "@/components/conversation/chat-name"
import { Conversation } from "@/components/conversation/conversation"
import { DeleteChat } from "@/components/conversation/delete-chat"
import { JobHeaderMarks } from "@/components/conversation/job-header"
import { whereOf } from "@/components/results/job-path"
import { Chats } from "@/components/shell/chats"
import { ChatsSheet } from "@/components/shell/chats-sheet"
import { Page } from "@/components/shell/page"
import { Today } from "@/components/shell/today"
import { jobById } from "@/lib/jobs/job"
import { getSetting } from "@/lib/settings"
import { messagesIn, type Chat } from "@/lib/threads"
import { greeting } from "@/lib/threads/setup"
import { lastEnd, runningTask, turnsSpent } from "@/lib/worker/tasks"

export async function ChatScreen({ chat }: { chat: Chat | null }) {
  const id = chat?.id ?? null
  const [page, running, opening, provider, github] = await Promise.all([
    id ? messagesIn(id, { before: null }) : { messages: [], earlier: null },
    id ? runningTask(id) : null,
    id ? null : greeting(),
    getSetting("provider"),
    getSetting("githubLogin"),
  ])
  const [spent, unfinished] = await Promise.all([
    id ? turnsSpent(id, { from: page.earlier?.at ?? null, until: null }) : [],
    id && !running ? lastEnd(id) : null,
  ])
  const job = chat?.jobId ? await jobById(chat.jobId) : null

  const asked = await headers()
  const origin = `${asked.get("x-forwarded-proto") ?? "http"}://${asked.get("host") ?? "localhost:7586"}`

  return (
    <Page
      current="chat"
      title={
        job ? (
          job.job.title
        ) : chat ? (
          <ChatName chat={chat.id} label={chat.label || "Chat"} />
        ) : (
          "New chat"
        )
      }
      subtitle={job && whereOf(job.job.company, job.job.location)}
      actions={
        <>
          {job && (
            <JobHeaderMarks
              proof={job.review?.requirements.map((one) => one.status) ?? null}
              stage={job.stage}
            />
          )}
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
      aside={<Today chat={id} job={chat?.jobId ?? null} />}
    >
      <Conversation
        key={id ?? "new"}
        chat={id}
        jobId={chat?.jobId ?? null}
        greeting={opening}
        messages={page.messages}
        earlier={page.earlier}
        running={running}
        unfinished={unfinished}
        spent={spent}
        github={github !== null}
        connected={provider !== null}
        origin={origin}
      />
    </Page>
  )
}
