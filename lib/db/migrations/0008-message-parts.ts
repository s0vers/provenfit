import type { Migration } from "../migrate"

export const messageParts: Migration = {
  id: "0008-message-parts",
  sql: `
alter table messages
  add column tool jsonb,
  add column reasoning text,
  add column file jsonb;
`,
}
