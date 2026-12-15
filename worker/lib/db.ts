const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS history (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL,
     checked_as TEXT,
     verdict TEXT NOT NULL,
     source TEXT NOT NULL,
     result_json TEXT NOT NULL,
     checked_at TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  "CREATE INDEX IF NOT EXISTS history_created_at ON history (created_at DESC)",
  `CREATE TABLE IF NOT EXISTS api_tokens (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     prefix TEXT NOT NULL,
     token_hash TEXT NOT NULL UNIQUE,
     created_at INTEGER NOT NULL,
     last_used_at INTEGER
   )`,
];

/**
 * Tables are created on first use (once per isolate), so a deploy needs no
 * separate migration step. Every statement is idempotent.
 */
const ready = new WeakMap<D1Database, Promise<unknown>>();
export function ensureSchema(db: D1Database): Promise<unknown> {
  let p = ready.get(db);
  if (!p) {
    p = db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    p.catch(() => ready.delete(db));
    ready.set(db, p);
  }
  return p;
}
