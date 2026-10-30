import { applyEvent } from "@/components/profile/chat/chat-events"
import { toast } from "@/components/ui/toast"
import type { ChatConversation, ChatEvent, ChatMessage } from "@/lib/chat-types"
import { readNdjson } from "@/lib/ndjson"

/** Talks to /api/chat: sends a message and streams the reply, stops it, and opens, starts or deletes a conversation. */
export function useConversation({
  setMessages,
  conversation,
  setConversation,
  ready,
  pending,
  setPending,
  controller,
  setController,
  onInput,
  onChanged,
  focus,
}: {
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>
  conversation: ChatConversation | null
  setConversation: (conversation: ChatConversation | null) => void
  ready: boolean
  pending: boolean
  setPending: (pending: boolean) => void
  controller: AbortController | null
  setController: (controller: AbortController | null) => void
  onInput: (value: string) => void
  onChanged: () => void
  /** Puts the cursor back in the message box. */
  focus: () => void
}) {
  async function send(text: string) {
    const message = text.trim()
    if (!message || pending || !ready) return
    const replyId = `a-${Date.now()}`
    setMessages((m) => [
      ...m,
      {
        id: `u-${Date.now()}`,
        role: "user",
        parts: [{ type: "text", text: message }],
      },
      { id: replyId, role: "assistant", parts: [] },
    ])
    onInput("")
    setPending(true)
    const run = new AbortController()
    setController(run)
    const update = (event: ChatEvent) =>
      setMessages((m) =>
        m.map((msg) =>
          msg.id === replyId
            ? { ...msg, parts: applyEvent(msg.parts, event) }
            : msg
        )
      )
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          conversationId: conversation?.id ?? null,
        }),
        signal: run.signal,
      })
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}))
        throw new Error(
          data.error ?? `The chat failed with HTTP ${response.status}`
        )
      }
      await readNdjson(
        response,
        (raw) => {
          const event = raw as ChatEvent
          if (event.type === "conversation")
            setConversation({
              id: event.id,
              title: event.title,
              updatedAt: new Date().toISOString(),
            })
          update(event)
          if (event.type === "tool-result" && event.changes?.length) onChanged()
        },
        run.signal
      )
    } catch (error) {
      if (run.signal.aborted)
        update({
          type: "text",
          text: "\n\n_Stopped. Changes made before you stopped are kept._",
        })
      else update({ type: "error", message: (error as Error).message })
    } finally {
      setPending(false)
      setController(null)
      focus()
    }
  }

  function startNew() {
    setMessages([])
    setConversation(null)
    focus()
  }

  async function open(next: ChatConversation) {
    try {
      const response = await fetch(
        `/api/chat?id=${encodeURIComponent(next.id)}`
      )
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      setMessages(await response.json())
      setConversation(next)
    } catch {
      toast.add({ title: "Could not open that conversation", type: "error" })
    }
  }

  async function remove() {
    if (
      !conversation ||
      !window.confirm("Delete this conversation? Your facts stay as they are.")
    )
      return
    try {
      const response = await fetch(
        `/api/chat?id=${encodeURIComponent(conversation.id)}`,
        { method: "DELETE" }
      )
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
    } catch {
      return toast.add({
        title: "Could not delete the conversation",
        type: "error",
      })
    }
    startNew()
  }

  return { send, stop: () => controller?.abort(), startNew, open, remove }
}
