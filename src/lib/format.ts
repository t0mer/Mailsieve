const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : dateFormat.format(date);
}

export function formatScore(score: number | null): string {
  return score === null ? "—" : String(Math.round(Math.min(Math.max(score, 0), 1) * 100));
}
