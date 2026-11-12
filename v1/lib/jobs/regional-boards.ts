import { adzuna } from "@/lib/jobs/adzuna"
import { bdjobs } from "@/lib/jobs/bdjobs"
import type { RegionalBoard } from "@/lib/jobs/regional"

/** Every regional board, for reading and checking pasted links to its postings. */
export const regionalBoards: RegionalBoard[] = [bdjobs, adzuna]
