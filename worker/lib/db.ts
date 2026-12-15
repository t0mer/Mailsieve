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
     last_used_at INTEGER,
     revoked_at INTEGER
   )`,
  // One row per API-token call. A single index keeps writes cheap (free D1 plan).
  `CREATE TABLE IF NOT EXISTS api_usage (
     id TEXT PRIMARY KEY,
     token_id TEXT NOT NULL,
     ts INTEGER NOT NULL,
     endpoint TEXT NOT NULL,
     outcome TEXT NOT NULL,
     verdict TEXT,
     cached INTEGER
   )`,
  "CREATE INDEX IF NOT EXISTS api_usage_ts ON api_usage (ts)",
];

/** Columns added after a table first shipped: added in place when missing. */
const ADDED_COLUMNS = [{ table: "api_tokens", column: "revoked_at", type: "INTEGER" }] as const;

async function migrate(db: D1Database): Promise<void> {
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  for (const { table, column, type } of ADDED_COLUMNS) {
    const present = await db
      .prepare(`SELECT 1 AS ok FROM pragma_table_info('${table}') WHERE name = ?`)
      .bind(column)
      .first<number>("ok");
    if (present) continue;
    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).run();
    } catch (err) {
      // Another isolate added it between our check and the ALTER: that's fine.
      if (!String(err).includes("duplicate column name")) throw err;
    }
  }
}

/**
 * Tables are created on first use (once per isolate), so a deploy needs no
 * separate migration step. Every statement is idempotent.
 */
const ready = new WeakMap<D1Database, Promise<unknown>>();
export function ensureSchema(db: D1Database): Promise<unknown> {
  let p = ready.get(db);
  if (!p) {
    p = migrate(db);
    p.catch(() => ready.delete(db));
    ready.set(db, p);
  }
  return p;
}

/** Forgets that the schema is ready, so the next call runs the migration again (tests). */
export function resetSchemaCache(db: D1Database): void {
  ready.delete(db);
}
