import type { UsageBucket, UsageReport, UsageToken } from "@shared/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  byToken,
  filtersToParams,
  granularity,
  MAX_SERIES,
  outcomeTotals,
  parseFilters,
  resolveRange,
  seriesByTime,
  summary,
  tokenColors,
  type UsageFilters,
} from "@/lib/usage";

const H = 3_600_000;
const DAY = 24 * H;
beforeEach(() => {
  vi.stubEnv("TZ", "UTC");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const token = (id: string, name: string, extra: Partial<UsageToken> = {}): UsageToken => ({
  id,
  name,
  prefix: `ms_${id}`,
  revoked: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  lastUsedAt: null,
  ...extra,
});
const bucket = (
  hour: string,
  tokenId: string,
  calls: number,
  extra: Partial<UsageBucket> = {},
): UsageBucket => ({
  hour,
  tokenId,
  endpoint: "check",
  calls,
  ok: calls,
  errors: 0,
  cached: 0,
  ...extra,
});
const filters = (f: Partial<UsageFilters> = {}): UsageFilters => ({
  range: "7d",
  tokens: null,
  kind: "check",
  ...f,
});

const report: UsageReport = {
  from: "2026-12-14T00:00:00.000Z",
  to: "2026-12-16T00:00:00.000Z",
  tokens: [token("a", "CRM sync"), token("b", "Old import", { revoked: true })],
  buckets: [
    bucket("2026-12-14T10:00:00.000Z", "a", 3, { ok: 2, errors: 1, cached: 1 }),
    bucket("2026-12-14T10:00:00.000Z", "b", 1),
    bucket("2026-12-15T09:00:00.000Z", "a", 4, { cached: 2 }),
    bucket("2026-12-15T09:00:00.000Z", "a", 5, { endpoint: "history" }),
  ],
  outcomes: [
    { tokenId: "a", endpoint: "check", outcome: "ok", calls: 6 },
    { tokenId: "a", endpoint: "check", outcome: "INVALID_EMAIL", calls: 1 },
    { tokenId: "b", endpoint: "check", outcome: "ok", calls: 1 },
    { tokenId: "a", endpoint: "history", outcome: "ok", calls: 5 },
  ],
};

describe("filters in the URL", () => {
  it("defaults to 7 days, all tokens, checks", () => {
    expect(parseFilters(new URLSearchParams("view=usage"))).toEqual({
      range: "7d",
      tokens: null,
      kind: "check",
    });
  });

  it("round-trips every field", () => {
    const f: UsageFilters = {
      range: "custom",
      from: "2026-12-01",
      to: "2026-12-10",
      tokens: ["a", "b"],
      kind: "all",
    };
    const params = filtersToParams(f);
    expect(params.get("view")).toBe("usage");
    expect(parseFilters(params)).toEqual(f);
  });

  it("ignores unknown values", () => {
    expect(parseFilters(new URLSearchParams("range=1y&kind=x&tokens="))).toEqual(filters());
  });
});

describe("resolveRange", () => {
  const now = new Date("2026-12-15T14:30:00.000Z");

  it("24h ends now", () => {
    expect(resolveRange(filters({ range: "24h" }), now)).toEqual({
      from: new Date(now.getTime() - DAY),
      to: now,
    });
  });

  it("day presets start at local midnight and include today", () => {
    expect(resolveRange(filters({ range: "7d" }), now)).toEqual({
      from: new Date("2026-12-09T00:00:00.000Z"),
      to: now,
    });
    const r = resolveRange(filters({ range: "90d" }), now);
    expect("from" in r && r.from.toISOString()).toBe("2026-09-17T00:00:00.000Z");
  });

  it("custom covers whole local days", () => {
    expect(
      resolveRange(filters({ range: "custom", from: "2026-12-01", to: "2026-12-03" }), now),
    ).toEqual({
      from: new Date("2026-12-01T00:00:00.000Z"),
      to: new Date("2026-12-04T00:00:00.000Z"),
    });
  });

  it.each([
    [{ from: "2026-12-05", to: "2026-12-01" }, "Start date must be before the end date"],
    [{ from: "2026-01-01", to: "2026-12-01" }, "Pick a range of 90 days or less"],
    [{ from: "12/01/2026", to: "2026-12-01" }, "Enter dates as YYYY-MM-DD"],
    [{ from: undefined, to: "2026-12-01" }, "Enter dates as YYYY-MM-DD"],
  ])("rejects a bad custom range %o", (dates, error) => {
    expect(resolveRange(filters({ range: "custom", ...dates }), now)).toEqual({ error });
  });

  it("accepts exactly 90 days", () => {
    const r = resolveRange(filters({ range: "custom", from: "2026-09-17", to: "2026-12-15" }), now);
    expect("from" in r).toBe(true);
  });
});

describe("granularity", () => {
  it("is hourly up to 48 hours, daily beyond", () => {
    const t = new Date("2026-12-15T00:00:00.000Z");
    expect(granularity(t, new Date(t.getTime() + 48 * H))).toBe("hour");
    expect(granularity(t, new Date(t.getTime() + 48 * H + 1))).toBe("day");
  });
});

describe("seriesByTime", () => {
  const range = {
    from: new Date("2026-12-13T00:00:00.000Z"),
    to: new Date("2026-12-15T20:00:00.000Z"),
  };

  it("zero-fills every local day in the range, per token", () => {
    expect(seriesByTime(report, filters(), range)).toEqual([
      { key: "2026-12-13T00:00:00.000Z", label: expect.any(String), a: 0, b: 0 },
      { key: "2026-12-14T00:00:00.000Z", label: expect.any(String), a: 3, b: 1 },
      { key: "2026-12-15T00:00:00.000Z", label: expect.any(String), a: 4, b: 0 },
    ]);
  });

  it("follows the kind filter", () => {
    const rows = seriesByTime(report, filters({ kind: "all" }), range);
    expect(rows.map((r) => r.a)).toEqual([0, 3, 9]);
    expect(seriesByTime(report, filters({ kind: "history" }), range).map((r) => r.a)).toEqual([
      0, 0, 5,
    ]);
  });

  it("uses hourly slots for short ranges", () => {
    const rows = seriesByTime(report, filters(), {
      from: new Date("2026-12-14T09:00:00.000Z"),
      to: new Date("2026-12-14T12:00:00.000Z"),
    });
    expect(rows.map((r) => [r.key, r.a])).toEqual([
      ["2026-12-14T09:00:00.000Z", 0],
      ["2026-12-14T10:00:00.000Z", 3],
      ["2026-12-14T11:00:00.000Z", 0],
    ]);
  });

  it("groups UTC hours into local days (half-hour zone)", () => {
    vi.stubEnv("TZ", "Asia/Kolkata");
    const late: UsageReport = {
      ...report,
      buckets: [bucket("2026-12-14T19:00:00.000Z", "a", 2)], // 00:30 on Dec 15 in India
    };
    const rows = seriesByTime(late, filters(), {
      from: new Date("2026-12-12T18:30:00.000Z"),
      to: new Date("2026-12-15T18:30:00.000Z"),
    });
    expect(rows.map((r) => r.a)).toEqual([0, 0, 2]);
  });

  it("folds tokens past the palette into Other", () => {
    const many = Array.from({ length: MAX_SERIES + 2 }, (_, i) => token(`t${i}`, `T${i}`));
    const r: UsageReport = {
      ...report,
      tokens: many,
      buckets: many.map((t) => bucket("2026-12-14T10:00:00.000Z", t.id, 1)),
    };
    const [, day] = seriesByTime(r, filters(), range);
    expect(day?.other).toBe(2);
    expect(day?.[`t${MAX_SERIES}`]).toBeUndefined();
  });
});

describe("summary", () => {
  it("totals the filtered calls", () => {
    expect(summary(report, filters())).toEqual({
      calls: 8,
      ok: 7,
      errors: 1,
      cached: 3,
      okRate: 7 / 8,
      cacheRate: 3 / 7,
    });
  });

  it("has no rates without calls", () => {
    expect(summary({ ...report, buckets: [] }, filters())).toEqual({
      calls: 0,
      ok: 0,
      errors: 0,
      cached: 0,
      okRate: null,
      cacheRate: null,
    });
  });
});

describe("byToken", () => {
  it("ranks tokens by calls with their share", () => {
    expect(byToken(report, filters()).map((r) => [r.token.id, r.calls, r.errors, r.share])).toEqual(
      [
        ["a", 7, 1, 7 / 8],
        ["b", 1, 0, 1 / 8],
      ],
    );
  });

  it("keeps only the picked tokens", () => {
    expect(byToken(report, filters({ tokens: ["b"] })).map((r) => r.token.id)).toEqual(["b"]);
  });
});

describe("outcomeTotals", () => {
  it("sums outcomes across tokens, most first", () => {
    expect(outcomeTotals(report, filters())).toEqual([
      { outcome: "ok", calls: 7 },
      { outcome: "INVALID_EMAIL", calls: 1 },
    ]);
  });
});

describe("tokenColors", () => {
  it("follows the token, not its rank or the filter", () => {
    const tokens = [token("a", "A"), token("b", "B"), token("c", "C")];
    const colors = tokenColors(tokens);
    expect(colors).toEqual({
      a: "var(--series-1)",
      b: "var(--series-2)",
      c: "var(--series-3)",
    });
  });

  it("gives tokens past the palette the Other colour", () => {
    const many = Array.from({ length: MAX_SERIES + 1 }, (_, i) => token(`t${i}`, `T${i}`));
    expect(tokenColors(many)[`t${MAX_SERIES}`]).toBe("var(--series-other)");
  });
});
