import type { Migration } from "../migrate"

export const interviewPrep: Migration = {
  id: "0006-interview-prep",
  sql: `
alter table applications add column interview_prep jsonb;
`,
}
