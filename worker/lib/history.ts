import type { CheckResult, HistoryEntry, HistorySource } from "@shared/types";

/** Newest entries kept; older ones are pruned on every insert. */
export const HISTORY_LIMIT = 1000;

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
];

/**
 * The table is created on first use (once per isolate), so a deploy needs no
 * separate migration step. Both statements are idempotent.
 */
const ready = new WeakMap<D1Database, Promise<unknown>>();
function ensureSchema(db: D1Database): Promise<unknown> {
  let p = ready.get(db);
  if (!p) {
    p = db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    p.catch(() => ready.delete(db));
    ready.set(db, p);
  }
  return p;
}

export async function saveCheck(
  db: D1Database,
  result: CheckResult,
  source: HistorySource,
  limit: number = HISTORY_LIMIT,
): Promise<string> {
  await ensureSchema(db);
  const id = crypto.randomUUID();
  // `cached` describes one response, not the check; store the check itself.
  const stored: CheckResult = { ...result, cached: false };
  await db.batch([
    db
      .prepare(
        `INSERT INTO history (id, email, checked_as, verdict, source, result_json, checked_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        result.email,
        result.checkedAs ?? null,
        result.verdict,
        source,
        JSON.stringify(stored),
        new Date().toISOString(),
        Date.now(),
      ),
    db
      .prepare(
        `DELETE FROM history WHERE id IN (
           SELECT id FROM history ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?
         )`,
      )
      .bind(limit),
  ]);
  return id;
}

interface Row {
  id: string;
  source: string;
  result_json: string;
  checked_at: string;
}

/** Newest first. Rows that no longer parse are skipped rather than failing the list. */
export async function listHistory(db: D1Database): Promise<HistoryEntry[]> {
  await ensureSchema(db);
  const { results } = await db
    .prepare(
      "SELECT id, source, result_json, checked_at FROM history ORDER BY created_at DESC, rowid DESC LIMIT ?",
    )
    .bind(HISTORY_LIMIT)
    .all<Row>();
  const entries: HistoryEntry[] = [];
  for (const row of results) {
    try {
      const result = JSON.parse(row.result_json) as CheckResult;
      entries.push({
        ...result,
        id: row.id,
        source: row.source === "api" ? "api" : "web",
        checkedAt: row.checked_at,
      });
    } catch {
      // skip a corrupt row
    }
  }
  return entries;
}

export async function deleteEntry(db: D1Database, id: string): Promise<boolean> {
  await ensureSchema(db);
  const { meta } = await db.prepare("DELETE FROM history WHERE id = ?").bind(id).run();
  return meta.changes > 0;
}

export async function clearHistory(db: D1Database): Promise<void> {
  await ensureSchema(db);
  await db.prepare("DELETE FROM history").run();
}
