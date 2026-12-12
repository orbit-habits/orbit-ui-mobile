/** The detached process of `emptyTrash`: `node settle-trash.mjs <entry>...` walks each trash entry, then deletes or keeps it. */

import { settleTrashEntry } from "./git-worktrees.mjs"

for (const entry of process.argv.slice(2)) {
  try { settleTrashEntry(entry) } catch { /* The entry stays, and a later sweep starts it again. */ }
}
