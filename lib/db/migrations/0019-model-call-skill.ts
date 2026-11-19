import type { Migration } from "../migrate"

export const modelCallSkill: Migration = {
  id: "0019-model-call-skill",
  sql: `
alter table model_calls add column skill text;
create index model_calls_skill on model_calls (skill, created_at) where skill is not null;
`,
}
