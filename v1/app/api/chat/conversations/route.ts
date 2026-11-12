import { conversations } from "@/lib/chat"

export async function GET() {
  return Response.json(await conversations())
}
