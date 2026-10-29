import { trace } from "@/lib/trace"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  return Response.json(await trace({ runId: id }))
}
