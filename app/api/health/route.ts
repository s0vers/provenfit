// Docker's health check and CI call this to learn the server is up.
export function GET() {
  return Response.json({ ok: true })
}
