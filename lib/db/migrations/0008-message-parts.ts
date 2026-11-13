import type { Migration } from "../migrate"

// A message can be more than words and a skill's card. The conversation shows each tool the agent called, the
// reasoning a model gave before its answer, and the document a user attached, so each is kept with its message.
export const messageParts: Migration = {
  id: "0008-message-parts",
  sql: /* sql */ `
alter table messages
  add column tool jsonb,
  add column reasoning text,
  add column file jsonb;
`,
}
