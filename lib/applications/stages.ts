export const stages = ["reviewed", "written", "applied", "interview", "offer", "rejected"] as const
export type Stage = (typeof stages)[number]

export const stageNames: Record<Stage, string> = {
  reviewed: "Reviewed",
  written: "Written",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
}

export const sent: Stage[] = ["applied", "interview", "offer", "rejected"]
export const responded: Stage[] = ["interview", "offer"]
