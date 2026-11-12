import type { Migration } from "../migrate"

// Interview prep is kept with the application it is for, so it is there on the day without paying for it again.
export const interviewPrep: Migration = {
  id: "0006-interview-prep",
  sql: /* sql */ `
alter table applications add column interview_prep jsonb;
`,
}
