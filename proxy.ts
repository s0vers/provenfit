import { NextResponse, type NextRequest } from "next/server"

/**
 * Provenfit has no accounts, so the browser on this machine is its only guard. A web page you visit must not be able
 * to drive it: a request is refused when it names a host Provenfit does not answer to (DNS rebinding), or when it
 * changes something and comes from another site (CSRF). Scripts and curl send neither header and pass.
 */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])
const allowedHosts = new Set([
  ...LOCAL_HOSTS,
  ...(process.env.PROVENFIT_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
])

const hostname = (host: string) => host.toLowerCase().replace(/:\d+$/, "")
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])

export function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? ""
  if (!allowedHosts.has(hostname(host))) {
    return new NextResponse(
      `Provenfit does not answer to ${hostname(host) || "this host"}. Add it to PROVENFIT_ALLOWED_HOSTS in .env.`,
      { status: 421 }
    )
  }
  if (SAFE_METHODS.has(request.method)) return NextResponse.next()

  const site = request.headers.get("sec-fetch-site")
  const origin = request.headers.get("origin")
  const crossSite =
    (site !== null && site !== "same-origin" && site !== "none") ||
    (origin !== null &&
      (!URL.canParse(origin) || new URL(origin).host !== host))
  if (crossSite)
    return new NextResponse("Cross-site requests are refused.", { status: 403 })
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
}
