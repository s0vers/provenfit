"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

import type { PostingCheck } from "@/lib/domain"

/** Rechecks a posting once it is on screen, and re-renders the page when the answer changed. */
export function PostingRecheck({
  jobId,
  status,
}: {
  jobId: string
  status?: PostingCheck["status"]
}) {
  const router = useRouter()
  useEffect(() => {
    void fetch("/api/postings/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<PostingCheck>) : null))
      .then((check) => {
        if (check && check.status !== status) router.refresh()
      })
  }, [jobId, status, router])
  return null
}
