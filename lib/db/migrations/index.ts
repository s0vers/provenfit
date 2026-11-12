import type { Migration } from "../migrate"
import { initial } from "./0001-initial"
import { modelCalls } from "./0002-model-calls"
import { boards } from "./0003-boards"
import { oneGeneralThread } from "./0004-one-general-thread"
import { learning } from "./0005-learning"
import { interviewPrep } from "./0006-interview-prep"

// In the order they apply. A migration that has shipped is never edited; add a new one.
export const migrations: Migration[] = [
  initial,
  modelCalls,
  boards,
  oneGeneralThread,
  learning,
  interviewPrep,
]
