import type { Metadata } from "next"
import { connection } from "next/server"

import { ProfilePage } from "@/components/profile/profile-page"
import { store } from "@/lib/store"
import { liveTask } from "@/lib/tasks"
import { toView } from "@/lib/views"

export const metadata: Metadata = { title: "User information" }

export default async function Page() {
  await connection()
  // First, so an upload whose process died is failed before the page reads the facts.
  const live = await liveTask("knowledge")
  const kb = await store.knowledgeBase()
  return (
    <ProfilePage
      initial={kb ? toView(kb) : null}
      upload={
        live && {
          id: live.id,
          fileName: (live.input as { fileName: string }).fileName,
        }
      }
    />
  )
}
