"use client"

import { useEffect, useEffectEvent, useState } from "react"
import { ChevronDownIcon, MessageSquareTextIcon } from "lucide-react"

import { BrandMark } from "@/components/brand"
import { FactHistory } from "@/components/profile/fact-history"
import { FactsList } from "@/components/profile/facts-list"
import { IdentityHeader } from "@/components/profile/identity-header"
import { KnowledgeChat } from "@/components/profile/knowledge-chat"
import { PreferencesForm } from "@/components/profile/preferences-form"
import { ProfileDocument } from "@/components/profile/profile-document"
import {
  SourcesPanel,
  type UploadTask,
} from "@/components/profile/sources-panel"
import { TaskProgress } from "@/components/task-progress"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { toast } from "@/components/ui/toast"
import { useTask } from "@/hooks/use-task"
import type { ChatConversation, ChatMessage } from "@/lib/chat-types"
import type { ChangeSummary, Chunk } from "@/lib/domain"
import { describeChanges } from "@/lib/format"
import type { KnowledgeBaseView } from "@/lib/views"

/**
 * Your profile as a document on the left, Provenfit docked on the right to change it by talking. Below desktop
 * width Provenfit moves into a drawer. Files, preferences, and the raw data sit one click away, not on the page.
 */
export function ProfilePage({
  initial,
  upload: live,
}: {
  initial: KnowledgeBaseView | null
  /** The resume or document upload running now, which this page follows to its end. */
  upload?: UploadTask
}) {
  const [kb, setKb] = useState(initial)
  const [upload, setUpload] = useState(live)
  const uploadTask = useTask(upload?.id)
  const [version, setVersion] = useState(0)
  // Every visit starts a fresh conversation; earlier ones stay one click away in the chat's history menu.
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [conversation, setConversation] = useState<ChatConversation | null>(
    null
  )
  const [draft, setDraft] = useState("")
  const [pending, setPending] = useState(false)
  const [controller, setController] = useState<AbortController | null>(null)
  const [focusSignal, setFocusSignal] = useState(0)
  const [drawer, setDrawer] = useState(false)
  const [sheet, setSheet] = useState<"sources" | "preferences" | null>(
    initial || live ? null : "sources"
  )

  function changed(next: KnowledgeBaseView | null) {
    setKb(next)
    setVersion((v) => v + 1)
  }

  async function refresh() {
    const response = await fetch("/api/profile")
    if (response.ok) changed(await response.json())
  }

  // The new facts show when the upload ends, wherever it was started from.
  const uploaded = useEffectEvent((next: KnowledgeBaseView) => {
    const { summary } = uploadTask.result as { summary: ChangeSummary }
    changed(next)
    toast.add({
      title: upload?.fileName ? `${upload.fileName} is in` : "Upload done",
      description: describeChanges(summary),
      type: "success",
    })
  })
  useEffect(() => {
    if (uploadTask.status !== "done") return
    void fetch("/api/profile")
      .then((response) => response.json())
      .then(uploaded)
  }, [uploadTask.status])

  function discuss(fact: Chunk) {
    setDraft(`About “${fact.title}”: `)
    // The docked chat is on screen from xl up; the drawer only exists below that width.
    if (!window.matchMedia("(min-width: 80rem)").matches) setDrawer(true)
    setFocusSignal((n) => n + 1)
  }

  const chatProps = {
    messages,
    setMessages,
    conversation,
    setConversation,
    ready: Boolean(kb),
    name: kb?.profile.name ?? "",
    facts: kb?.chunks ?? [],
    input: draft,
    onInput: setDraft,
    focusSignal,
    onChanged: refresh,
    pending,
    setPending,
    controller,
    setController,
  }
  const review = kb?.chunks.filter((c) => c.status !== "confirmed").length ?? 0

  return (
    <div className="grid min-w-0 gap-10 xl:grid-cols-[minmax(0,1fr)_25rem]">
      <div className="flex min-w-0 flex-col gap-12">
        <TaskProgress task={uploadTask} />
        {kb ? (
          <>
            <IdentityHeader
              kb={kb}
              review={review}
              onAddSource={() => setSheet("sources")}
            />
            <ProfileDocument
              kb={kb}
              onChanged={refresh}
              onDiscuss={discuss}
              onEditPreferences={() => setSheet("preferences")}
            />
            <UnderTheHood
              kb={kb}
              version={version}
              onChanged={refresh}
              onDiscuss={discuss}
            />
          </>
        ) : (
          <Welcome onStart={() => setSheet("sources")} />
        )}
      </div>

      {/* Below the page header at load and pinned on scroll, so the composer is always on screen. */}
      <aside className="hidden xl:sticky xl:top-[4.5rem] xl:block xl:h-[calc(100dvh-6.5rem)]">
        <KnowledgeChat {...chatProps} />
      </aside>

      {/* Dark, not signal green: the Resume download stays the one primary action on the page. */}
      <Button
        size="xl"
        className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 rounded-full shadow-[0_8px_24px_-8px_oklch(0_0_0/0.35)] xl:hidden"
        onClick={() => setDrawer(true)}
      >
        <MessageSquareTextIcon data-icon="inline-start" />
        Ask Provenfit
      </Button>
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          side="bottom"
          className="gap-0 rounded-t-2xl p-0 data-[side=bottom]:h-[88dvh] xl:hidden"
          showCloseButton={false}
        >
          <SheetTitle className="sr-only">Chat with Provenfit</SheetTitle>
          <span
            aria-hidden
            className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-border"
          />
          <KnowledgeChat {...chatProps} framed={false} />
        </SheetContent>
      </Sheet>

      <Sheet
        open={sheet !== null}
        onOpenChange={(open) => !open && setSheet(null)}
      >
        <SheetContent
          side="right"
          className="w-full gap-0 overflow-y-auto sm:max-w-xl"
        >
          <SheetHeader className="border-b">
            <SheetTitle>
              {sheet === "preferences"
                ? "What you are looking for"
                : "Add a resume or notes"}
            </SheetTitle>
          </SheetHeader>
          <div className="p-4">
            {sheet === "sources" && (
              <SourcesPanel
                kb={kb}
                running={uploadTask.status === "running"}
                onStarted={(next) => {
                  setUpload(next)
                  setSheet(null)
                }}
              />
            )}
            {sheet === "preferences" && kb && (
              <PreferencesForm
                key={`${kb.builtAt}-${version}`}
                kb={kb}
                onSaved={(next) => {
                  changed(next)
                  setSheet(null)
                }}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <section className="flex flex-col items-start gap-5 rounded-2xl border bg-card p-8">
      <span className="flex size-11 items-center justify-center rounded-xl bg-signal/25">
        <BrandMark className="size-6" />
      </span>
      <h1 className="font-display text-[length:calc(var(--display-scale)*2.25rem)] leading-none">
        <span className="display-mark">Start with your resume</span>
      </h1>
      <Button variant="signal" size="xl" onClick={onStart}>
        Add your resume
      </Button>
    </section>
  )
}

/** A whole section that opens on request. Its content mounts only when open, so closed sections load nothing. */
function Disclosure({
  title,
  meta,
  children,
}: {
  title: string
  meta?: string
  children: React.ReactNode
}) {
  return (
    <Collapsible className="group/disclosure rounded-xl border">
      <CollapsibleTrigger className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40">
        <span className="flex-1 font-medium">{title}</span>
        {meta && (
          <span className="text-sm text-muted-foreground tabular-nums">
            {meta}
          </span>
        )}
        <ChevronDownIcon className="size-4 text-muted-foreground transition-transform duration-150 group-data-open/disclosure:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t p-4">
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The raw material behind the page: every change and every fact as stored. */
function UnderTheHood({
  kb,
  version,
  onChanged,
  onDiscuss,
}: {
  kb: KnowledgeBaseView
  version: number
  onChanged: () => void
  onDiscuss: (fact: Chunk) => void
}) {
  return (
    <section className="flex flex-col gap-4 border-t pt-8">
      <h2 className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        Under the hood
      </h2>
      <Disclosure title="History">
        <FactHistory version={`${version}`} onChanged={onChanged} />
      </Disclosure>
      <Disclosure title="All facts" meta={`${kb.chunks.length} facts`}>
        <FactsList
          facts={kb.chunks}
          onChanged={onChanged}
          onDiscuss={onDiscuss}
        />
      </Disclosure>
    </section>
  )
}
