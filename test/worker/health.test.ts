import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("GET /api/health", () => {
  it("returns ok with the package version", async () => {
    const res = await exports.default.fetch("https://mailsieve.test/api/health");
    expect(res.status).toBe(200);
    const body = await res.json<{ status: string; version: string }>();
    expect(body.status).toBe("ok");
    expect(body.version).toMatch(/^\d{4}\.\d{1,2}\.\d+$/);
  });
});
