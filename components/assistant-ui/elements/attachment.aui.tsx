"use client"

import { type PropsWithChildren, useState, type FC, isValidElement } from "react"
import { XIcon, PlusIcon, FileText, Loader2Icon, AlertCircleIcon } from "lucide-react"
import { AttachmentPrimitive, ComposerPrimitive, MessagePrimitive } from "@assistant-ui/react"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { Dialog, DialogTitle, DialogContent, DialogTrigger } from "@/components/ui/dialog"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { TooltipIconButton } from "@/components/assistant-ui/tooltip-icon-button"
import { useAttachmentState } from "../attachment-state"
import { cn } from "@/lib/utils"

type AttachmentPreviewProps = {
  src: string
  name: string
}

const AttachmentPreview: FC<AttachmentPreviewProps> = ({ src, name }) => {
  const [isLoaded, setIsLoaded] = useState(false)
  return (
    <img
      src={src}
      alt={`Preview of ${name}`}
      className={cn(
        "block h-auto max-h-[80vh] w-auto max-w-full rounded-sm object-contain transition-opacity duration-300 motion-reduce:transition-none",
        isLoaded
          ? "aui-attachment-preview-image-loaded opacity-100"
          : "aui-attachment-preview-image-loading opacity-0",
      )}
      onLoad={() => setIsLoaded(true)}
    />
  )
}

type AttachmentPreviewDialogProps = PropsWithChildren<{
  src: string | undefined
  name: string
}>

const AttachmentPreviewDialog: FC<AttachmentPreviewDialogProps> = ({ children, src, name }) => {
  if (!src) return children

  return (
    <Dialog>
      <DialogTrigger
        nativeButton={false}
        className="aui-attachment-preview-trigger cursor-zoom-in"
        render={isValidElement(children) ? children : <button type="button">{children}</button>}
      />
      <DialogContent className="aui-attachment-preview-dialog-content p-2 sm:max-w-3xl [&_svg]:text-background [&>button]:rounded-full [&>button]:bg-foreground/60 [&>button]:p-1 [&>button]:opacity-100 [&>button]:ring-0! [&>button]:hover:bg-foreground/80">
        <DialogTitle className="aui-sr-only sr-only">Preview {name}</DialogTitle>
        <div className="aui-attachment-preview relative mx-auto flex max-h-[80dvh] w-full items-center justify-center overflow-hidden rounded-sm bg-background">
          <AttachmentPreview src={src} name={name} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

const AttachmentThumb: FC<{ src: string | undefined }> = ({ src }) => {
  return (
    <Avatar className="aui-attachment-tile-avatar h-full w-full rounded-none after:hidden">
      <AvatarImage
        src={src}
        alt=""
        className="aui-attachment-tile-image rounded-none object-cover"
      />
      <AvatarFallback>
        <FileText className="aui-attachment-tile-fallback-icon size-6 stroke-[1.5] text-muted-foreground/80" />
      </AvatarFallback>
    </Avatar>
  )
}

const AttachmentUI: FC = () => {
  const { isComposer, src, isImage, name, typeLabel, isUploading, isError, errorMessage } =
    useAttachmentState()

  // A document is named, in the composer and on the message it was sent with. A bare tile says a file is
  // there but not which.
  if (!isImage)
    return (
      <AttachmentPrimitive.Root
        className={cn(
          "aui-attachment-root relative flex max-w-full items-center gap-2 rounded-xl bg-muted px-3 py-2 text-sm",
          isComposer && "pe-9",
        )}
      >
        <FileText
          aria-hidden="true"
          className="size-4 flex-none stroke-[1.5] text-muted-foreground"
        />
        <span className="truncate">
          <span className="sr-only">{typeLabel} attachment </span>
          <AttachmentPrimitive.Name />
        </span>
        {isComposer && <AttachmentRemove name={name} centered />}
      </AttachmentPrimitive.Root>
    )

  return (
    <TooltipProvider>
      <Tooltip>
        <AttachmentPrimitive.Root
          className={cn(
            "aui-attachment-root relative",
            isComposer && "animate-in duration-200 fade-in-0 zoom-in-95 motion-reduce:animate-none",
            isImage && !isComposer && "aui-attachment-root-message only:*:first:size-24",
          )}
        >
          <AttachmentPreviewDialog src={src} name={name}>
            <TooltipTrigger
              render={
                <div
                  className={cn(
                    "aui-attachment-tile relative size-14 overflow-hidden rounded-[calc(var(--composer-radius,1rem)-var(--composer-padding,8px))] bg-muted transition-transform outline-none after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-black/10 after:transition-colors after:ring-inset hover:after:bg-foreground/10 focus-visible:ring-1 focus-visible:ring-ring/50 motion-reduce:transition-none dark:after:ring-white/10",
                    src ? "cursor-zoom-in active:scale-[0.96]" : "cursor-default",
                    isError && "after:ring-destructive/60 dark:after:ring-destructive/60",
                  )}
                  role={src ? "button" : "group"}
                  tabIndex={0}
                  aria-label={`${src ? `Preview ${name}` : `${typeLabel} attachment ${name}`}${
                    isError ? ", upload failed" : isUploading ? ", uploading" : ""
                  }`}
                />
              }
            >
              <AttachmentThumb src={src} />
              {isUploading && (
                <div
                  aria-hidden="true"
                  className="aui-attachment-tile-uploading absolute inset-0 flex animate-in items-center justify-center bg-background/60 backdrop-blur-[2px] fade-in-0 motion-reduce:animate-none"
                >
                  <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
                </div>
              )}
              {isError && (
                <div
                  aria-hidden="true"
                  className="aui-attachment-tile-error absolute inset-0 flex animate-in items-center justify-center bg-background/70 backdrop-blur-[2px] fade-in-0 motion-reduce:animate-none"
                >
                  <AlertCircleIcon className="size-4 text-destructive" />
                </div>
              )}
            </TooltipTrigger>
          </AttachmentPreviewDialog>
          {isComposer && <AttachmentRemove name={name} />}
        </AttachmentPrimitive.Root>
        <TooltipContent side="top">
          <AttachmentPrimitive.Name />
          {errorMessage && <p className="aui-attachment-error-message">{errorMessage}</p>}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

const AttachmentRemove: FC<{ name: string; centered?: boolean }> = ({ name, centered }) => {
  return (
    <AttachmentPrimitive.Remove
      render={
        <TooltipIconButton
          tooltip={`Remove ${name}`}
          className={cn(
            "aui-attachment-tile-remove absolute end-1 size-5 rounded-full bg-black/50! text-white after:absolute after:-inset-1.5 hover:bg-black/70! hover:text-white! active:scale-[0.96] motion-reduce:transition-none",
            centered ? "end-2 top-1/2 -translate-y-1/2" : "top-1",
          )}
          side="top"
        />
      }
    >
      <XIcon className="aui-attachment-remove-icon size-3 stroke-[2.5]" />
    </AttachmentPrimitive.Remove>
  )
}

export const UserMessageAttachments: FC = () => {
  return (
    <div className="aui-user-message-attachments-end col-span-full col-start-1 row-start-1 flex w-full flex-row justify-end gap-2 empty:hidden">
      <MessagePrimitive.Attachments>{() => <AttachmentUI />}</MessagePrimitive.Attachments>
    </div>
  )
}

export const ComposerAttachments: FC = () => {
  return (
    <div className="aui-composer-attachments flex w-full flex-row items-center gap-2 overflow-x-auto empty:hidden">
      <ComposerPrimitive.Attachments>{() => <AttachmentUI />}</ComposerPrimitive.Attachments>
    </div>
  )
}

export const ComposerAddAttachment: FC = () => {
  return (
    <ComposerPrimitive.AddAttachment
      render={
        <TooltipIconButton
          tooltip="Add Attachment"
          side="bottom"
          variant="ghost"
          size="icon"
          className="aui-composer-add-attachment size-7 rounded-full text-muted-foreground hover:bg-muted-foreground/15 hover:text-foreground active:scale-[0.96] motion-reduce:transition-none dark:border-muted-foreground/15 dark:hover:bg-muted-foreground/30"
          aria-label="Add Attachment"
        />
      }
    >
      <PlusIcon className="aui-attachment-add-icon size-4" />
    </ComposerPrimitive.AddAttachment>
  )
}
