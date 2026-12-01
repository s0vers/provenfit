import type { Migration } from "../migrate"

export const canApply: Migration = {
  id: "0035-can-apply",
  sql: `
alter table jobs add column can_apply text check (can_apply in ('can', 'cannot', 'unclear'));
alter table jobs add column apply_reason text;
alter table jobs add column apply_kept boolean not null default false;
`,
}
