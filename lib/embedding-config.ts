/**
 * Vectors from different models live in different spaces, so every stored vector records its model and
 * comparisons only ever happen within one model. Changing the model re-embeds the facts on next use. Changing
 * the dimensions needs a fresh database: the vector columns are created once, at their first size.
 */
export const EMBEDDING_MODEL = "nomic-embed-text-v1.5/q8-unbatched"
export const EMBEDDING_DIMENSIONS = 768
