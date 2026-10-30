/** A step that failed while the work went on with less. Each is stored with the step's error message. */
export type WarningCode =
  "claims-unchecked" | "ats-missing" | "requirements-missing" | "score-missing"
export type Warnings = Partial<Record<WarningCode, string>>

/** Undefined when none is left, so a record with no warnings stores no field. */
export const someWarnings = (warnings: Warnings) =>
  Object.keys(warnings).length ? warnings : undefined
