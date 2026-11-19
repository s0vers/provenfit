import Link from "next/link"
import type { ComponentProps } from "react"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type Look = Pick<NonNullable<Parameters<typeof buttonVariants>[0]>, "variant" | "size">

export function ButtonLink({
  href,
  external,
  variant,
  size,
  className,
  children,
}: Look & {
  href: string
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
