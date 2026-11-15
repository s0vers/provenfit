/**
 * A reason Provenfit gives itself, such as a posting that is not stored or a resume not written yet, in words
 * written for the user. It is shown as it is and never blamed on the provider. Its own module, with nothing
 * imported, so the lowest modules can raise one.
 */
export class PlainError extends Error {}
