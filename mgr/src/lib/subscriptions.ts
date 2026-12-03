import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { at } from "./home";

export function signalBoard() {
  const file = at("state/signals/events.sqlite");
  if (!existsSync(file)) return { subscriptions: [], monitors: [] };
  const db = new Database(file, { readwrite: true, create: false });
  try {
    db.exec("pragma query_only=on");
    const monitors = db
      .query<{ explicitOnly: number; pullOnly: number }, []>(
        "select * from source_status order by name",
      )
      .all()
      .map((row) => ({
        ...row,
        explicitOnly: Boolean(row.explicitOnly),
        pullOnly: Boolean(row.pullOnly),
      }));
    const subscriptions = db
      .query<{ sources: string }, []>(
        `select s.thread, s.name, s.scope, s.tier, s.sources, s.revision, s.updated_at as updatedAt,
          count(case when j.state in ('ready','review','sending') then 1 end) as pending
        from subs s left join jobs j on j.sub=s.id group by s.id order by s.thread,s.name`,
      )
      .all()
      .map((row) => ({ ...row, sources: JSON.parse(row.sources) }));
    return { subscriptions, monitors };
  } finally {
    db.close();
  }
}
