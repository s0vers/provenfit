import { liveTasks } from "@/lib/tasks/follow"

/** The running tasks, for the sidebar indicator. */
export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get("live") !== "1")
    return Response.json({ error: "Ask for ?live=1." }, { status: 400 })
  return Response.json(await liveTasks())
}
