import Link from "next/link"
import type { ComponentProps } from "react"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type Look = Pick<NonNullable<Parameters<typeof buttonVariants>[0]>, "variant" | "size">

/**
 * A link that looks like a button. It goes somewhere, so it is a link to a keyboard and a screen reader, and
 * opens in a new tab or is copied like one; a button dressed up to navigate is announced as a button and is
 * neither. A link out of the app opens in a new tab.
 */
export function ButtonLink({
  href,
  external,
  variant,
  size,
  className,
  children,
}: Look & {
  href: string
  /** The link leaves the app, or opens a file, and should not replace the page the user is on. */
  external?: boolean
  className?: string
  children: ComponentProps<"a">["children"]
}) {
  const look = cn(buttonVariants({ variant, size }), className)
  return external ? (
    <a href={href} target="_blank" rel="noreferrer" className={look}>
      {children}
    </a>
  ) : (
    <Link href={href} className={look}>
      {children}
    </Link>
  )
}
