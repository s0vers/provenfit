"use client"

import { removeSearch } from "@/app/actions"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"

/** Deleting a search stops it looking, which the user may not mean, so it is confirmed first. */
export function DeleteSearch({ id, name, jobs }: { id: string; name: string; jobs: number }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="secondary" size="sm" />}>
        Delete
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {jobs === 0
              ? "The search has found no jobs yet."
              : `It stops looking. The ${jobs} ${jobs === 1 ? "job it found stays" : "jobs it found stay"}, with their reviews and anything written for them.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <form action={removeSearch.bind(null, id)}>
            <AlertDialogAction type="submit" variant="destructive">
              Delete search
            </AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
