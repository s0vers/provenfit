"use client"

import { PlusIcon } from "lucide-react"

import { PasteJob } from "@/components/paste-job"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"

/** The paste form behind a header button, open on arrival when a paste is already running. */
export function AddJob({ live }: { live: string | null }) {
  return (
    <Sheet defaultOpen={live !== null}>
      <SheetTrigger render={<Button variant="signal" />}>
        <PlusIcon data-icon="inline-start" />
        Add a job
      </SheetTrigger>
      <SheetContent className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="pr-12">
          <SheetTitle>Tailor for a job you found</SheetTitle>
        </SheetHeader>
        <div className="px-4 pb-4">
          <PasteJob live={live} />
        </div>
      </SheetContent>
    </Sheet>
  )
}
