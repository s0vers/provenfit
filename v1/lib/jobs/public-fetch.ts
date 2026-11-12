import "server-only"

import { lookup, type LookupAddress } from "node:dns"
import { BlockList, isIP } from "node:net"

import { Agent, fetch, type RequestInit } from "undici"

/**
 * Links come from job boards and from what you paste, and the server fetches them, so a link must not reach
 * this machine, its Docker network, the local network, or a cloud metadata endpoint.
 */
const PRIVATE = new BlockList()
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  PRIVATE.addSubnet(address, prefix, "ipv4")
for (const [address, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  PRIVATE.addSubnet(address, prefix, "ipv6")

export class PrivateAddressError extends Error {
  constructor() {
    super(
      "That link points at this computer or a private network. Use a public link."
    )
  }
}

const isPrivate = (address: string) =>
  PRIVATE.check(address, isIP(address) === 6 ? "ipv6" : "ipv4")

/**
 * The address is checked when the socket connects, on the address it connects to, so a name that resolves to
 * a public address for a check and a private one a moment later cannot slip through.
 */
const agent = new Agent({
  connect: {
    lookup: (hostname, options, callback) =>
      lookup(hostname, { ...options, all: true }, (error, addresses) => {
        if (error) return callback(error, "", 0)
        if (addresses.some((a) => isPrivate(a.address)))
          return callback(new PrivateAddressError(), "", 0)
        if (options.all)
          return (
            callback as (error: null, addresses: LookupAddress[]) => void
          )(null, addresses)
        callback(null, addresses[0].address, addresses[0].family)
      }),
  },
})

/** fetch for links Provenfit did not choose. A literal IP never reaches the lookup, so it is checked here. */
export function publicFetch(url: URL, init: RequestInit = {}) {
  const host = url.hostname.replace(/^\[|\]$/g, "")
  if (isIP(host) && isPrivate(host))
    return Promise.reject(new PrivateAddressError())
  return fetch(url, { ...init, dispatcher: agent }).catch((error) => {
    throw error?.cause instanceof PrivateAddressError ? error.cause : error
  })
}

export type PublicResponse = Awaited<ReturnType<typeof publicFetch>>
