"use client"

import { Trash2Icon } from "lucide-react"

import { deleteChat } from "@/app/actions"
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/** Deleting a chat takes what was said in it, so it is confirmed first. What it stored stays. */
export function DeleteChat({ chat, label }: { chat: string; label: string }) {
  return (
    <AlertDialog>
      <Tooltip>
        <TooltipTrigger
          render={
            <AlertDialogTrigger
              render={<Button variant="secondary" size="icon-sm" aria-label="Delete chat" />}
            />
          }
        >
          <Trash2Icon />
        </TooltipTrigger>
        <TooltipContent>Delete chat</TooltipContent>
      </Tooltip>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{label}”?</AlertDialogTitle>
          <AlertDialogDescription>
            What was said in it goes, and a reply still running stops. Facts and documents it saved
            stay. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <form action={deleteChat.bind(null, chat)}>
            <AlertDialogAction type="submit" variant="destructive">
              Delete chat
            </AlertDialogAction>
          </form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
