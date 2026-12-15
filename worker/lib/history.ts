import type { CheckResult, HistoryEntry, HistorySource } from "@shared/types";
import { ensureSchema } from "./db";

/** Newest entries kept; older ones are pruned on every insert. */
export const HISTORY_LIMIT = 1000;

export async function saveCheck(
  db: D1Database,
  result: CheckResult,
  source: HistorySource,
  limit: number = HISTORY_LIMIT,
): Promise<string> {
  await ensureSchema(db);
  const id = crypto.randomUUID();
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
        // A cache hit keeps its original time and `cached: true`, so old verdicts don't look new.
        JSON.stringify(result),
        result.checkedAt,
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
