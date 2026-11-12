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

/** Deleting a search takes its jobs, reviews and written documents with it, so it is confirmed first. */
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
              : `Its ${jobs} ${jobs === 1 ? "job goes" : "jobs go"} with it, along with their reviews and anything written for them. This cannot be undone.`}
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
