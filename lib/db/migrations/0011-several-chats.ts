import type { Migration } from "../migrate"

// The one conversation becomes one chat among many, so the index that held it to one goes. Its fixed title
// is cleared, so it is named from what it is about like any chat. A deleted chat must not take its tasks with
// it: a stopped reply records its cost against its task after the chat is gone, and that cost still counts.
export const severalChats: Migration = {
  id: "0011-several-chats",
  sql: /* sql */ `
drop index threads_one_general;
update threads set title = '' where kind = 'general' and title = 'Chat';
alter table tasks drop constraint tasks_thread_id_fkey;
alter table tasks add constraint tasks_thread_id_fkey
  foreign key (thread_id) references threads (id) on delete set null;
`,
}
