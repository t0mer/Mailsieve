import { Download, FileJson, History as HistoryIcon, SearchX, Trash2 } from "lucide-react";
import { useId, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import type { Verdict } from "@shared/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { HistoryDetailSheet } from "@/components/HistoryDetailSheet";
import { NativeSelect } from "@/components/NativeSelect";
import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { VerdictBadge } from "@/components/VerdictBadge";
import { LoadingState } from "@/components/states/LoadingState";
import { Badge } from "@/components/ui/badge";
import { useHistory, type HistoryEntry } from "@/hooks/useHistory";
import { TABLET_UP_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import { exportResults } from "@/lib/export";
import { formatDate, formatScore } from "@/lib/format";
import { friendlyError } from "@/lib/error-copy";
import { VERDICT_META, VERDICT_ORDER } from "@/lib/verdict-meta";

const PAGE_SIZE = 100;
type SortOrder = "newest" | "oldest";

function isVerdict(value: string): value is Verdict {
  return value in VERDICT_META;
}

const EMPTY: HistoryEntry[] = [];

/** "Web" for checks made in the dashboard, "API" for token callers. */
function SourceBadge({ entry }: { entry: HistoryEntry }) {
  return (
    <Badge
      variant="outline"
      title={entry.source === "api" ? "Checked via the API" : "Checked in the dashboard"}
    >
      {entry.source === "api" ? "API" : "Web"}
    </Badge>
  );
}

export default function History() {
  const history = useHistory();
  const { state } = history;
  const entries = state.status === "ready" ? state.entries : EMPTY;
  const isTabletUp = useMediaQuery(TABLET_UP_QUERY);
  const [query, setQuery] = useState("");
  const [verdict, setVerdict] = useState<Verdict | "all">("all");
  const [sort, setSort] = useState<SortOrder>("newest");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const openDetails = (id: string) => (event: MouseEvent<HTMLElement>) => {
    openerRef.current = event.currentTarget;
    setSelectedId(id);
  };
  const ids = { search: useId(), verdict: useId(), sort: useId() };

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = entries.filter(
      (entry) =>
        (verdict === "all" || entry.verdict === verdict) &&
        (needle === "" ||
          entry.email.toLowerCase().includes(needle) ||
          entry.checkedAs?.toLowerCase().includes(needle) === true ||
          entry.reason.toLowerCase().includes(needle)),
    );
    return matches.sort((a, b) =>
      sort === "newest"
        ? b.checkedAt.localeCompare(a.checkedAt)
        : a.checkedAt.localeCompare(b.checkedAt),
    );
  }, [entries, query, verdict, sort]);

  const visible = filtered.slice(0, limit);
  const selected = entries.find((entry) => entry.id === selectedId) ?? null;

  const deleteEntry = (entry: HistoryEntry) => {
    history.remove(entry).then(
      () => {
        if (selectedId === entry.id) setSelectedId(null);
        toast.success(`Deleted ${entry.email}`);
      },
      (error: unknown) => toast.error(friendlyError(error).message),
    );
  };

  /** After a re-check the server holds a new entry: show it in the open sheet. */
  const onRechecked = async (email: string) => {
    const known = new Set(entries.map((e) => e.id));
    const fresh = await history.refresh();
    const added = fresh.find((e) => e.email === email && !known.has(e.id));
    if (added) setSelectedId(added.id);
    return added !== undefined;
  };

  const resetFilters = () => {
    setQuery("");
    setVerdict("all");
  };

  if (state.status === "loading") return <LoadingState label="Loading history…" />;
  if (state.status === "error") {
    const error = friendlyError(state.error);
    return (
      <ErrorState
        title="Couldn't load history"
        message={error.message}
        onRetry={error.retryable ? history.reload : undefined}
      />
    );
  }

  if (entries.length === 0) {
    return (
      <EmptyState
        icon={HistoryIcon}
        title="No checks yet"
        description="Checks you make while signed in, and API checks sent with the token, are saved here."
        action={
          <Button asChild>
            <Link to="/">Check an address</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="rounded-2xl shadow-sm">
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.search}>Search history</Label>
              <Input
                id={ids.search}
                type="search"
                placeholder="Email or reason"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setLimit(PAGE_SIZE);
                }}
                className="h-10"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.verdict}>Verdict</Label>
              <NativeSelect
                id={ids.verdict}
                value={verdict}
                onChange={(event) => {
                  const value = event.target.value;
                  setVerdict(isVerdict(value) ? value : "all");
                  setLimit(PAGE_SIZE);
                }}
              >
                <option value="all">All verdicts</option>
                {VERDICT_ORDER.map((v) => (
                  <option key={v} value={v}>
                    {VERDICT_META[v].label}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.sort}>Sort by date</Label>
              <NativeSelect
                id={ids.sort}
                value={sort}
                onChange={(event) => setSort(event.target.value === "oldest" ? "oldest" : "newest")}
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </NativeSelect>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => exportResults(filtered, "csv", "mailsieve-history")}
            >
              <Download aria-hidden="true" />
              Export CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => exportResults(filtered, "json", "mailsieve-history")}
            >
              <FileJson aria-hidden="true" />
              Export JSON
            </Button>
            <ConfirmDialog
              trigger={
                <Button variant="destructive" size="sm" className="sm:ml-auto">
                  <Trash2 aria-hidden="true" />
                  Clear all
                </Button>
              }
              title="Clear all history?"
              description="This permanently deletes every saved check on the server, including API checks."
              confirmLabel="Clear history"
              onConfirm={() => {
                history.clear().then(
                  () => toast.success("History cleared"),
                  (error: unknown) => toast.error(friendlyError(error).message),
                );
              }}
            />
          </div>
        </CardContent>
      </Card>

      <p aria-live="polite" className="text-sm text-muted-foreground">
        Showing {visible.length} of {filtered.length} {filtered.length === 1 ? "check" : "checks"}
        {filtered.length !== entries.length && ` (filtered from ${entries.length})`}
      </p>

      {filtered.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No matching checks"
          description="Try a different search or verdict."
          action={
            <Button variant="outline" onClick={resetFilters}>
              Clear filters
            </Button>
          }
        />
      ) : isTabletUp ? (
        <Card className="rounded-2xl py-0 shadow-sm">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-full pl-4">Email</TableHead>
                <TableHead>Verdict</TableHead>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead>Checked</TableHead>
                <TableHead className="pr-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="w-full max-w-0 pl-4">
                    <Button
                      variant="link"
                      className="h-auto max-w-full justify-start truncate p-0 font-mono text-sm"
                      title={entry.email}
                      onClick={openDetails(entry.id)}
                      aria-label={`View details for ${entry.email}`}
                    >
                      <span className="truncate">{entry.email}</span>
                    </Button>
                  </TableCell>
                  <TableCell>
                    <VerdictBadge verdict={entry.verdict} />
                  </TableCell>
                  <TableCell>
                    <SourceBadge entry={entry} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatScore(entry.score)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {formatDate(entry.checkedAt)}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => deleteEntry(entry)}
                      aria-label={`Delete ${entry.email}`}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((entry) => (
            <li key={entry.id}>
              <Card className="rounded-2xl shadow-sm" size="sm">
                <CardContent className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <Button
                      variant="link"
                      className="h-auto min-w-0 justify-start p-0 text-left font-mono text-sm break-all whitespace-normal"
                      onClick={openDetails(entry.id)}
                      aria-label={`View details for ${entry.email}`}
                    >
                      {entry.email}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="-mt-1 -mr-1"
                      onClick={() => deleteEntry(entry)}
                      aria-label={`Delete ${entry.email}`}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <VerdictBadge verdict={entry.verdict} />
                    <SourceBadge entry={entry} />
                    <span>Score {formatScore(entry.score)}</span>
                    <span>{formatDate(entry.checkedAt)}</span>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {filtered.length > visible.length && (
        <Button
          variant="outline"
          className="self-center"
          onClick={() => setLimit((n) => n + PAGE_SIZE)}
        >
          Show {Math.min(PAGE_SIZE, filtered.length - visible.length)} more
        </Button>
      )}

      <HistoryDetailSheet
        entry={selected}
        onClose={() => setSelectedId(null)}
        onRechecked={onRechecked}
        onDelete={deleteEntry}
        returnFocusTo={() => openerRef.current}
      />
    </div>
  );
}
