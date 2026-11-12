import type { Migration } from "../migrate"
import { initial } from "./0001-initial"
import { modelCalls } from "./0002-model-calls"

// In the order they apply. A migration that has shipped is never edited; add a new one.
export const migrations: Migration[] = [initial, modelCalls]
