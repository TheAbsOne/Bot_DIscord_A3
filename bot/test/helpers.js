// D1 giả lập bằng SQLite có sẵn trong Node, đủ cho các lệnh store.js dùng.
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export function fakeD1() {
  const sql = new DatabaseSync(":memory:");
  const folder = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) sql.exec(readFileSync(new URL(file, folder), "utf8"));
  const statement = (text, args = []) => ({
    bind: (...values) => statement(text, values),
    all: async () => ({ results: sql.prepare(text).all(...args) }),
    first: async (column) => { const row = sql.prepare(text).get(...args); return row ? (column ? row[column] : row) : null; },
    run: async () => ({ meta: { changes: sql.prepare(text).run(...args).changes } }),
  });
  return { sql, prepare: (text) => statement(text), batch: async (list) => { for (const s of list) await s.run(); } };
}
