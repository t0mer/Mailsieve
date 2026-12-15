import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import type { TokenUsage } from "@/lib/usage";
import { formatCount, formatPercent } from "./format";

function TokenName({ usage, color }: { usage: TokenUsage; color: string }) {
  const { token } = usage;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden="true"
        className="size-3 shrink-0 rounded-sm"
        style={{ background: color }}
      />
      <span className="min-w-0">
        <span className="block font-medium break-words">{token.name}</span>
        <span className="block font-mono text-xs text-muted-foreground">{token.prefix}…</span>
      </span>
      {token.revoked && <Badge variant="secondary">Revoked</Badge>}
    </span>
  );
}

const okRate = (u: TokenUsage) => formatPercent(u.calls ? u.ok / u.calls : null);
const lastUsed = (u: TokenUsage) => (u.token.lastUsedAt ? formatDate(u.token.lastUsedAt) : "Never");

/** Which integration uses the API most: a table on wide screens, cards on phones. */
export function UsageByToken({
  usage,
  colors,
}: {
  usage: TokenUsage[];
  colors: Record<string, string>;
}) {
  const color = (u: TokenUsage) => colors[u.token.id] ?? "var(--series-other)";
  return (
    <section
      aria-labelledby="usage-tokens-title"
      className="min-w-0 rounded-2xl border bg-card p-4 shadow-sm"
    >
      <h2 id="usage-tokens-title" className="font-semibold">
        By token
      </h2>
      <div className="mt-3 hidden md:block">
        <Table>
          <TableCaption className="sr-only">Calls by token</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Token</TableHead>
              <TableHead className="text-right">Calls</TableHead>
              <TableHead className="text-right">Success</TableHead>
              <TableHead className="text-right">Errors</TableHead>
              <TableHead className="text-right">Share</TableHead>
              <TableHead>Last used</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {usage.map((u) => (
              <TableRow key={u.token.id}>
                <TableCell className="whitespace-normal">
                  <TokenName usage={u} color={color(u)} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatCount(u.calls)}</TableCell>
                <TableCell className="text-right tabular-nums">{okRate(u)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatCount(u.errors)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatPercent(u.share)}</TableCell>
                <TableCell className="whitespace-normal">{lastUsed(u)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul aria-label="Calls by token" className="mt-3 flex flex-col gap-3 md:hidden">
        {usage.map((u) => (
          <li key={u.token.id} className="rounded-xl border p-3">
            <TokenName usage={u} color={color(u)} />
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Calls</dt>
              <dd className="text-right">{formatCount(u.calls)}</dd>
              <dt className="text-muted-foreground">Success</dt>
              <dd className="text-right">{okRate(u)}</dd>
              <dt className="text-muted-foreground">Errors</dt>
              <dd className="text-right">{formatCount(u.errors)}</dd>
              <dt className="text-muted-foreground">Share</dt>
              <dd className="text-right">{formatPercent(u.share)}</dd>
              <dt className="text-muted-foreground">Last used</dt>
              <dd className="text-right">{lastUsed(u)}</dd>
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}
