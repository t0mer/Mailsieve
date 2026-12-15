import type { UsageToken } from "@shared/types";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tokenLabel, type RangePreset, type UsageFilters, type UsageKind } from "@/lib/usage";

const RANGES: { value: RangePreset; label: string; short: string }[] = [
  { value: "24h", label: "Last 24 hours", short: "24 h" },
  { value: "7d", label: "7 days", short: "7 d" },
  { value: "30d", label: "30 days", short: "30 d" },
  { value: "90d", label: "90 days", short: "90 d" },
  { value: "custom", label: "Custom range", short: "Custom" },
];

const KINDS: { value: UsageKind; label: string }[] = [
  { value: "check", label: "Checks" },
  { value: "history", label: "History" },
  { value: "all", label: "All calls" },
];

const toDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

interface Props {
  filters: UsageFilters;
  tokens: UsageToken[];
  rangeError: string | null;
  onChange: (next: UsageFilters) => void;
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onSelect,
}: {
  label: string;
  options: { value: T; label: string; short?: string }[];
  value: T;
  onSelect: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
      {options.map((o) => (
        <Button
          key={o.value}
          type="button"
          size="sm"
          variant={o.value === value ? "default" : "ghost"}
          aria-pressed={o.value === value}
          aria-label={o.short ? o.label : undefined}
          onClick={() => onSelect(o.value)}
        >
          {o.short ?? o.label}
        </Button>
      ))}
    </div>
  );
}

/** One filter row above everything it scopes: range first, then tokens and call kind. */
export function UsageFiltersBar({ filters, tokens, rangeError, onChange }: Props) {
  const picked = filters.tokens;
  const pickedNames = tokens.filter((t) => picked?.includes(t.id)).map(tokenLabel);
  const tokensSummary = !picked
    ? "All tokens"
    : pickedNames.length === 1
      ? (pickedNames[0] ?? "1 token")
      : `${picked.length} tokens`;

  const setRange = (range: RangePreset) => {
    if (range !== "custom") return onChange({ ...filters, range, from: undefined, to: undefined });
    const today = new Date();
    const weekAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    onChange({
      ...filters,
      range,
      from: filters.from ?? toDay(weekAgo),
      to: filters.to ?? toDay(today),
    });
  };

  const toggleToken = (id: string, on: boolean) => {
    // From "all tokens", picking one token shows just that token.
    const current = picked ?? [];
    const next = on ? [...new Set([...current, id])] : current.filter((x) => x !== id);
    // Every token picked (or none) means "all tokens", which also follows new tokens.
    const all = next.length === 0 || tokens.every((t) => next.includes(t.id));
    onChange({ ...filters, tokens: all ? null : next });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Range" options={RANGES} value={filters.range} onSelect={setRange} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Tokens: ${tokensSummary}`}
              className="max-w-full"
            >
              <span className="truncate">{tokensSummary}</span>
              <ChevronDown aria-hidden="true" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-w-[calc(100vw-2rem)]">
            <DropdownMenuLabel>Show tokens</DropdownMenuLabel>
            <DropdownMenuCheckboxItem
              checked={!picked}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => onChange({ ...filters, tokens: null })}
            >
              All tokens
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            {tokens.map((t) => (
              <DropdownMenuCheckboxItem
                key={t.id}
                checked={!!picked?.includes(t.id)}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(on) => toggleToken(t.id, on === true)}
              >
                <span className="truncate">{tokenLabel(t)}</span>
                <span className="ml-auto font-mono text-xs text-muted-foreground">{t.prefix}…</span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Segmented
          label="Call type"
          options={KINDS}
          value={filters.kind}
          onSelect={(kind) => onChange({ ...filters, kind })}
        />
      </div>
      {filters.range === "custom" && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="usage-from">From</Label>
            <Input
              id="usage-from"
              type="date"
              className="w-auto"
              value={filters.from ?? ""}
              aria-invalid={rangeError ? true : undefined}
              aria-describedby={rangeError ? "usage-range-error" : undefined}
              onChange={(e) => onChange({ ...filters, from: e.target.value || undefined })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="usage-to">To</Label>
            <Input
              id="usage-to"
              type="date"
              className="w-auto"
              value={filters.to ?? ""}
              aria-invalid={rangeError ? true : undefined}
              aria-describedby={rangeError ? "usage-range-error" : undefined}
              onChange={(e) => onChange({ ...filters, to: e.target.value || undefined })}
            />
          </div>
          {rangeError && (
            <p id="usage-range-error" role="alert" className="text-sm text-destructive">
              {rangeError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
