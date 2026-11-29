import type { Migration } from "../migrate"

export const messagePages: Migration = {
  id: "0027-message-pages",
  sql: `
drop index messages_thread;
create index messages_page on messages (thread_id, created_at, id);
`,
}
