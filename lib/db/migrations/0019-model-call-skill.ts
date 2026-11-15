import type { Migration } from "../migrate"

// A paid step shows what it will cost before it runs, worked out from what the same skill used the last few
// times. A call names only itself, and the three writers share the claim check, so each call keeps the skill it
// ran in. A chat round runs in none.
export const modelCallSkill: Migration = {
  id: "0019-model-call-skill",
  sql: /* sql */ `
alter table model_calls add column skill text;
create index model_calls_skill on model_calls (skill, created_at) where skill is not null;
`,
}
