import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import deliverable from "../fixtures/check-deliverable.json";
import invalidFormat from "../fixtures/check-invalid-format.json";
import homepage from "../fixtures/homepage.html?raw";
import homepageNoSecret from "../fixtures/homepage-no-secret.html?raw";
import { UpstreamError } from "../../worker/lib/errors";
import { createLogger } from "../../worker/lib/log";
import {
  buildCheckUrl,
  checkEmail,
  extractSecret,
  fetchSecret,
  getSecret,
  IN_FLIGHT_MAX_MS,
  md5Hex,
  resetSecretCache,
  USER_AGENT,
} from "../../worker/upstream/mailboxlayer";
import { FIXTURE_SECRET, json, mockUpstream, unauthorized } from "./helpers";

const opts = { secretTtlSeconds: 30, log: createLogger("error", "test") };

beforeEach(() => resetSecretCache());
afterEach(() => vi.restoreAllMocks());

describe("md5Hex", () => {
  it("matches known vectors", () => {
    expect(md5Hex("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(md5Hex("The quick brown fox jumps over the lazy dog")).toBe(
      "9e107d9d372bb6826bd81d3542a419d6",
    );
  });
});

describe("buildCheckUrl", () => {
  it.each(["a+b@example.com", "x=y@example.com", "50%@example.com", "üser@bücher.de"])(
    "round-trips %s and hashes the raw address",
    (email) => {
      const url = new URL(buildCheckUrl(email, "s3cret"));
      expect(url.searchParams.get("email_address")).toBe(email);
      expect(url.searchParams.get("secret_key")).toBe(md5Hex(email + "s3cret"));
      expect(url.searchParams.get("smtp")).toBe("1");
    },
  );

  it("percent-encodes + rather than sending a literal (space)", () => {
    expect(buildCheckUrl("a+b@example.com", "s")).toContain("email_address=a%2Bb%40example.com");
  });
});

describe("secret extraction", () => {
  it("reads scl_request_secret from the real homepage markup", async () => {
    expect(await extractSecret(new Response(homepage))).toBe(FIXTURE_SECRET);
  });

  it("returns null when the input is missing", async () => {
    expect(await extractSecret(new Response(homepageNoSecret))).toBeNull();
  });

  it("fetchSecret throws SECRET_NOT_FOUND when the input is missing", async () => {
    mockUpstream({ homepage: () => new Response(homepageNoSecret), check: () => json({}) });
    await expect(fetchSecret()).rejects.toMatchObject({ kind: "SECRET_NOT_FOUND" });
  });

  it("sends the fixed User-Agent", async () => {
    const { spy } = mockUpstream({ check: () => json({}) });
    await fetchSecret();
    const init = spy.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get("User-Agent")).toBe(USER_AGENT);
  });
});

describe("secret cache", () => {
  it("shares one in-flight fetch between concurrent callers", async () => {
    const { calls } = mockUpstream({ check: () => json({}) });
    const results = await Promise.all([getSecret(30), getSecret(30), getSecret(30)]);
    expect(results).toEqual([FIXTURE_SECRET, FIXTURE_SECRET, FIXTURE_SECRET]);
    expect(calls.homepage).toBe(1);
  });

  it("refetches after the TTL", async () => {
    const { calls } = mockUpstream({ check: () => json({}) });
    let t = 1_000_000;
    await getSecret(30, () => t);
    t += 29_000;
    await getSecret(30, () => t);
    expect(calls.homepage).toBe(1);
    t += 2_000;
    await getSecret(30, () => t);
    expect(calls.homepage).toBe(2);
  });

  it("abandons an in-flight fetch that never settles", async () => {
    let first = true;
    const { calls } = mockUpstream({
      homepage: () => {
        if (first) {
          first = false;
          return new Promise<Response>(() => {}); // e.g. owning request was cancelled
        }
        return new Response(homepage);
      },
      check: () => json({}),
    });
    let t = 1_000_000;
    void getSecret(30, () => t);
    t += IN_FLIGHT_MAX_MS + 1;
    await expect(getSecret(30, () => t)).resolves.toBe(FIXTURE_SECRET);
    expect(calls.homepage).toBe(2);
  });

  it("does not cache a failed fetch", async () => {
    let fail = true;
    const { calls } = mockUpstream({
      homepage: () => (fail ? new Response("down", { status: 503 }) : new Response(homepage)),
      check: () => json({}),
    });
    await expect(getSecret(30)).rejects.toBeInstanceOf(UpstreamError);
    fail = false;
    await expect(getSecret(30)).resolves.toBe(FIXTURE_SECRET);
    expect(calls.homepage).toBe(2);
  });
});

describe("checkEmail", () => {
  it("returns the raw payload on success", async () => {
    const { calls } = mockUpstream({ check: () => json(deliverable) });
    await expect(checkEmail("postmaster@gmail.com", opts)).resolves.toEqual(deliverable);
    expect(calls.check[0]?.searchParams.get("secret_key")).toBe(
      md5Hex("postmaster@gmail.com" + FIXTURE_SECRET),
    );
  });

  it("refreshes the secret once and retries on Unauthorized", async () => {
    let n = 0;
    const { calls } = mockUpstream({
      check: () => (n++ === 0 ? unauthorized() : json(deliverable)),
    });
    await expect(checkEmail("postmaster@gmail.com", opts)).resolves.toEqual(deliverable);
    expect(calls.check).toHaveLength(2);
    expect(calls.homepage).toBe(2);
  });

  it("refreshes and retries on success:false (non-format error)", async () => {
    let n = 0;
    mockUpstream({
      check: () =>
        n++ === 0
          ? json({ success: false, error: { code: 999, type: "x", info: "boom" } })
          : json(deliverable),
    });
    await expect(checkEmail("postmaster@gmail.com", opts)).resolves.toEqual(deliverable);
  });

  it("throws UPSTREAM_ERROR with the upstream info when the retry also fails", async () => {
    const { calls } = mockUpstream({
      check: () => json({ success: false, error: { code: 999, type: "x", info: "boom" } }),
    });
    await expect(checkEmail("postmaster@gmail.com", opts)).rejects.toMatchObject({
      kind: "UPSTREAM_ERROR",
      message: "boom",
    });
    expect(calls.check).toHaveLength(2);
  });

  it("maps the format error (code 211) without retrying", async () => {
    const { calls } = mockUpstream({ check: () => json(invalidFormat) });
    await expect(checkEmail("a@b.co", opts)).rejects.toMatchObject({ kind: "INVALID_FORMAT" });
    expect(calls.check).toHaveLength(1);
  });

  it("passes a timeout AbortSignal to fetch", async () => {
    const { spy } = mockUpstream({ check: () => json(deliverable) });
    await checkEmail("postmaster@gmail.com", opts);
    for (const [, init] of spy.mock.calls) expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["TIMEOUT", new DOMException("timed out", "TimeoutError")],
    ["UPSTREAM_ERROR", new TypeError("connection reset")],
  ])("maps a body-stream failure after headers to %s", async (kind, error) => {
    mockUpstream({
      check: () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.error(error);
            },
          }),
        ),
    });
    await expect(checkEmail("a@b.co", opts)).rejects.toMatchObject({ kind });
  });

  it("a homepage body failure is an UpstreamError, not a crash", async () => {
    mockUpstream({
      homepage: () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.error(new TypeError("reset"));
            },
          }),
        ),
      check: () => json({}),
    });
    await expect(fetchSecret()).rejects.toBeInstanceOf(UpstreamError);
  });

  it("concurrent requests failing on the same secret trigger one refetch", async () => {
    let round = 0;
    const { calls } = mockUpstream({
      homepage: () => {
        round++;
        return new Response(homepage);
      },
      check: () => (round === 1 ? unauthorized() : json(deliverable)),
    });
    const results = await Promise.all(
      [1, 2, 3].map(() => checkEmail("postmaster@gmail.com", opts)),
    );
    expect(results).toEqual([deliverable, deliverable, deliverable]);
    expect(calls.homepage).toBe(2);
  });

  it("maps a fetch timeout to TIMEOUT", async () => {
    mockUpstream({
      check: () => {
        throw new DOMException("timed out", "TimeoutError");
      },
    });
    await expect(checkEmail("a@b.co", opts)).rejects.toMatchObject({ kind: "TIMEOUT" });
  });
});
