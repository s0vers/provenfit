"use client"

import { MessagesSquareIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"

/**
 * The list of chats as a side sheet, for screens too narrow for the Today panel that otherwise holds it. Opening
 * a chat from it closes it.
 */
export function ChatsSheet({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="secondary" size="sm" className="xl:hidden" />}>
        <MessagesSquareIcon />
        Chats
      </SheetTrigger>
      <SheetContent className="gap-0 border-0 bg-card p-5 shadow-raised">
        <SheetTitle className="mb-4 flex h-7 items-center text-lg font-semibold tracking-tight">
          Chats
        </SheetTitle>
        <div
          className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1"
          onClick={(event) => {
            if ((event.target as Element).closest("a")) setOpen(false)
          }}
        >
          {children}
        </div>
      </SheetContent>
    </Sheet>
  )
}
