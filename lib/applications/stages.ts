// Shapes only, with no database code, so the page that shows stages can import this file.

/** Where an application stands, in the order one usually moves through them. */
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

// An application counts as sent from the moment the user applied, whatever happened next.
export const sent: Stage[] = ["applied", "interview", "offer", "rejected"]
// A response is the employer taking it further. A rejection after applying is an answer, but not this one.
export const responded: Stage[] = ["interview", "offer"]
