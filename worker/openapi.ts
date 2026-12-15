import { version } from "../package.json";

const errorResponse = (description: string, example: { code: string; message: string }) => ({
  description,
  content: {
    "application/json": {
      schema: { $ref: "#/components/schemas/Error" },
      example: { error: example },
    },
  },
});

const exampleResult = {
  email: "postmaster@gmail.com",
  verdict: "deliverable",
  reason: "Mailbox exists",
  score: 0.48,
  didYouMean: null,
  checks: {
    formatValid: true,
    mxFound: true,
    smtpCheck: true,
    catchAll: false,
    role: true,
    disposable: false,
    free: true,
  },
  user: "postmaster",
  domain: "gmail.com",
  cached: false,
  checkedAt: "2026-12-15T09:14:20.000Z",
  raw: { email: "postmaster@gmail.com", status: "deliverable", sub_status: "role_account" },
};

const checkResponses = {
  "200": {
    description: "Check result",
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/CheckResult" },
        example: exampleResult,
      },
    },
  },
  "400": errorResponse(
    "Missing, too long or malformed address, or a non-JSON POST body. Also returned when upstream itself rejects the address syntax.",
    {
      code: "INVALID_EMAIL",
      message: "That doesn't look like a valid email address",
    },
  ),
  "401": errorResponse("API_TOKEN is set and the bearer token is missing or wrong", {
    code: "UNAUTHORIZED",
    message: "A valid bearer token is required",
  }),
  "422": errorResponse(
    "Upstream can't verify this address: it echoed a different address or flagged a locally valid address as invalid. (A +tag after the first character is stripped before the check; see checkedAs.)",
    {
      code: "UNSUPPORTED_ADDRESS",
      message: "The upstream checker can't verify this address form",
    },
  ),
  "429": {
    ...errorResponse("Rate limit exceeded", {
      code: "RATE_LIMITED",
      message: "Too many requests — try again in 60 seconds",
    }),
    headers: {
      "Retry-After": { description: "Seconds to wait", schema: { type: "integer" } },
    },
  },
  "500": errorResponse("Unexpected error", { code: "INTERNAL", message: "Something went wrong" }),
  "502": errorResponse("Upstream secret unavailable (UPSTREAM_SECRET) or upstream error", {
    code: "UPSTREAM_ERROR",
    message: "Upstream error: Unauthorized",
  }),
  "504": errorResponse("Upstream timed out", {
    code: "UPSTREAM_TIMEOUT",
    message: "Upstream did not respond in time",
  }),
};

/** OpenAPI 3.1 description of the Mailsieve API (served at /api/openapi.json). */
export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Mailsieve API",
    version,
    description:
      "Checks whether an email address exists, via mailboxlayer. Results are cached; bulk checks are done client-side one address at a time.",
    license: { name: "Apache-2.0", identifier: "Apache-2.0" },
  },
  servers: [{ url: "/" }],
  tags: [{ name: "check" }, { name: "meta" }],
  paths: {
    "/api/check": {
      get: {
        tags: ["check"],
        operationId: "checkEmailGet",
        summary: "Check one address",
        security: [{}, { bearerAuth: [] }],
        parameters: [
          {
            name: "email",
            in: "query",
            required: true,
            description: "Address to check (max 254 characters)",
            schema: { type: "string", maxLength: 254 },
            example: "postmaster@gmail.com",
          },
          {
            name: "fresh",
            in: "query",
            required: false,
            description: "`1` bypasses the cache read (the result is still cached)",
            schema: { type: "string", enum: ["1", "true", "0", "false"] },
          },
        ],
        responses: checkResponses,
      },
      post: {
        tags: ["check"],
        operationId: "checkEmailPost",
        summary: "Check one address (JSON body)",
        security: [{}, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email"],
                properties: {
                  email: { type: "string", maxLength: 254 },
                  fresh: { type: "boolean", default: false },
                },
              },
              example: { email: "postmaster@gmail.com", fresh: false },
            },
          },
        },
        responses: checkResponses,
      },
    },
    "/api/health": {
      get: {
        tags: ["meta"],
        operationId: "health",
        summary:
          "Service health; upstream reachability comes from a homepage fetch cached for 60 s",
        security: [],
        responses: {
          "200": {
            description: "Health",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Health" },
                example: { status: "ok", version, upstream: "reachable" },
              },
            },
          },
        },
      },
    },
    "/api/openapi.json": {
      get: {
        tags: ["meta"],
        operationId: "openapi",
        summary: "This OpenAPI document",
        security: [],
        responses: {
          "200": { description: "OpenAPI 3.1 document", content: { "application/json": {} } },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        description: "Required on /api/check only when the API_TOKEN secret is set",
      },
    },
    schemas: {
      Verdict: {
        type: "string",
        enum: ["deliverable", "undeliverable", "risky", "invalid", "unknown"],
      },
      CheckResult: {
        type: "object",
        required: [
          "email",
          "verdict",
          "reason",
          "score",
          "didYouMean",
          "checks",
          "user",
          "domain",
          "cached",
          "checkedAt",
          "raw",
        ],
        properties: {
          email: { type: "string", description: "The address as sent" },
          checkedAs: {
            type: "string",
            description:
              "Only present when a +tag was stripped: the base address that was actually checked",
          },
          verdict: { $ref: "#/components/schemas/Verdict" },
          reason: { type: "string" },
          score: { type: ["number", "null"], minimum: 0, maximum: 1 },
          didYouMean: { type: ["string", "null"] },
          checks: {
            type: "object",
            required: [
              "formatValid",
              "mxFound",
              "smtpCheck",
              "catchAll",
              "role",
              "disposable",
              "free",
            ],
            properties: {
              formatValid: { type: "boolean" },
              mxFound: { type: "boolean" },
              smtpCheck: { type: "boolean" },
              catchAll: { type: ["boolean", "null"] },
              role: { type: "boolean" },
              disposable: { type: "boolean" },
              free: { type: "boolean" },
            },
          },
          user: { type: "string" },
          domain: { type: "string" },
          cached: { type: "boolean" },
          checkedAt: { type: "string", format: "date-time" },
          raw: {
            type: "object",
            additionalProperties: true,
            description: "Untouched upstream payload",
          },
        },
      },
      Health: {
        type: "object",
        required: ["status", "version", "upstream"],
        properties: {
          status: { const: "ok" },
          version: { type: "string" },
          upstream: { type: "string", enum: ["reachable", "unreachable"] },
        },
      },
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: {
                type: "string",
                enum: [
                  "INVALID_EMAIL",
                  "UNAUTHORIZED",
                  "RATE_LIMITED",
                  "NOT_FOUND",
                  "UPSTREAM_SECRET",
                  "UPSTREAM_ERROR",
                  "UPSTREAM_TIMEOUT",
                  "UNSUPPORTED_ADDRESS",
                  "INTERNAL",
                ],
              },
              message: { type: "string" },
            },
          },
        },
      },
    },
  },
} as const;
