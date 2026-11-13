import { connection } from "next/server"

import { ChatScreen } from "@/components/conversation/chat-screen"

/** A new chat. Nothing is stored until its first message, which gives it an address of its own. */
export default async function Home() {
  // Everything here reads the database, so nothing can be rendered when the image is built.
  await connection()
  return <ChatScreen chat={null} />
}
