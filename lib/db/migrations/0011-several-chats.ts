import type { Migration } from "../migrate"

export const severalChats: Migration = {
  id: "0011-several-chats",
  sql: `
drop index threads_one_general;
update threads set title = '' where kind = 'general' and title = 'Chat';
alter table tasks drop constraint tasks_thread_id_fkey;
alter table tasks add constraint tasks_thread_id_fkey
  foreign key (thread_id) references threads (id) on delete set null;
`,
}
