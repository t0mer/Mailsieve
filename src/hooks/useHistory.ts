import type { CheckResult } from "@shared/types";
import { createLocalStore } from "@/lib/local-store";
import { STORAGE_KEYS } from "@/lib/storage";

export const HISTORY_LIMIT = 1000;

export interface HistoryEntry extends CheckResult {
  id: string;
}

const VERDICTS = new Set(["deliverable", "undeliverable", "risky", "invalid", "unknown"]);

function isEntry(value: unknown): value is HistoryEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === "string" &&
    typeof entry.email === "string" &&
    (entry.checkedAs === undefined || typeof entry.checkedAs === "string") &&
    typeof entry.verdict === "string" &&
    VERDICTS.has(entry.verdict) &&
    typeof entry.checkedAt === "string" &&
    typeof entry.reason === "string" &&
    (entry.score === null || typeof entry.score === "number") &&
    typeof entry.checks === "object" &&
    entry.checks !== null
  );
}

/** Keeps only well-formed entries so corrupt or foreign data never crashes the UI. */
export function sanitizeHistory(raw: unknown): HistoryEntry[] {
  return Array.isArray(raw) ? raw.filter(isEntry).slice(0, HISTORY_LIMIT) : [];
}

export const historyStore = createLocalStore(STORAGE_KEYS.history, sanitizeHistory);

function newId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Newest first; the oldest entries are dropped past HISTORY_LIMIT. */
export function addToHistory(result: CheckResult): HistoryEntry {
  const entry: HistoryEntry = { ...result, id: newId() };
  historyStore.set((entries) => [entry, ...entries].slice(0, HISTORY_LIMIT));
  return entry;
}

export function removeFromHistory(id: string): void {
  historyStore.set((entries) => entries.filter((entry) => entry.id !== id));
}

export function clearHistory(): void {
  historyStore.set([]);
}

export function useHistory(): HistoryEntry[] {
  return historyStore.use();
}
