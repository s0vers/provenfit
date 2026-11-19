import { connection } from "next/server"

import { ChatScreen } from "@/components/conversation/chat-screen"

export default async function Home() {
  await connection()
  return <ChatScreen chat={null} />
}
