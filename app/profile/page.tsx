import type { Metadata } from "next"
import { connection } from "next/server"

import { ProfilePage } from "@/components/profile/profile-page"
import { store } from "@/lib/store"
import { toView } from "@/lib/views"

export const metadata: Metadata = { title: "User information" }

export default async function Page() {
  await connection()
  const kb = await store.knowledgeBase()
  return <ProfilePage initial={kb ? toView(kb) : null} />
}
