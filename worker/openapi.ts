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
  "401": errorResponse("No API token was sent, or the token is wrong or revoked", {
    code: "UNAUTHORIZED",
    message: "An API token is required",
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

const historyUnauthorized = errorResponse("Neither a valid API token nor a session", {
  code: "UNAUTHORIZED",
  message: "Sign in or send a valid API token",
});

const historyRateLimited = checkResponses["429"];

/** Session callers must send a same-origin Origin header on DELETE. */
const historyForbidden = errorResponse("Cross-site request with the session cookie", {
  code: "FORBIDDEN",
  message: "Cross-site request refused",
});

const tokensUnauthorized = errorResponse("Not signed in (an API token can't manage tokens)", {
  code: "UNAUTHORIZED",
  message: "Sign in to manage API tokens",
});

const usageUnauthorized = errorResponse("Not signed in (an API token can't read usage)", {
  code: "UNAUTHORIZED",
  message: "Sign in to see API usage",
});

const exampleToken = {
  id: "0b7a6f3e-51c2-4f0e-8d2a-6c1e9b3f4a10",
  name: "CRM sync",
  prefix: "ms_Ab3x",
  createdAt: "2026-12-15T09:30:00.000Z",
  lastUsedAt: null,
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
  tags: [
    { name: "check" },
    { name: "history" },
    { name: "auth" },
    { name: "tokens" },
    { name: "usage" },
    { name: "meta" },
  ],
  paths: {
    "/api/check": {
      get: {
        tags: ["check"],
        operationId: "checkEmailGet",
        summary: "Check one address",
        description:
          "Needs an API token or the dashboard session. Checks made with a token are saved to History as `api`. The dashboard's own Check page may also check signed out (same-origin browser requests only); those checks aren't saved.",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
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
        description:
          "Needs an API token or the dashboard session. Checks made with a token are saved to History as `api`. The dashboard's own Check page may also check signed out (same-origin browser requests only); those checks aren't saved.",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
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
    "/api/history": {
      get: {
        tags: ["history"],
        operationId: "historyList",
        summary:
          "Saved checks, newest first (up to 1,000). Checks are saved when made with an API token or while signed in.",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          "200": {
            description: "History",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["entries"],
                  properties: {
                    entries: {
                      type: "array",
                      items: { $ref: "#/components/schemas/HistoryEntry" },
                    },
                  },
                },
                example: {
                  entries: [
                    { ...exampleResult, id: "6f1c0a52-3d0e-4a8e-9a57-1c2b9d6f0e11", source: "api" },
                  ],
                },
              },
            },
          },
          "401": historyUnauthorized,
          "429": historyRateLimited,
        },
      },
      delete: {
        tags: ["history"],
        operationId: "historyClear",
        summary: "Delete every saved check",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        responses: {
          "204": { description: "Cleared" },
          "401": historyUnauthorized,
          "403": historyForbidden,
          "429": historyRateLimited,
        },
      },
    },
    "/api/history/{id}": {
      delete: {
        tags: ["history"],
        operationId: "historyDelete",
        summary: "Delete one saved check",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            description: "Entry id from GET /api/history",
            schema: { type: "string", format: "uuid" },
            example: "6f1c0a52-3d0e-4a8e-9a57-1c2b9d6f0e11",
          },
        ],
        responses: {
          "204": { description: "Deleted" },
          "401": historyUnauthorized,
          "403": historyForbidden,
          "404": errorResponse("No entry with that id", {
            code: "NOT_FOUND",
            message: "No such history entry",
          }),
          "429": historyRateLimited,
        },
      },
    },
    "/api/tokens": {
      get: {
        tags: ["tokens"],
        operationId: "tokensList",
        summary: "API tokens, newest first. The tokens themselves are never returned.",
        security: [{ cookieAuth: [] }],
        responses: {
          "200": {
            description: "Tokens",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["tokens"],
                  properties: {
                    tokens: { type: "array", items: { $ref: "#/components/schemas/ApiToken" } },
                  },
                },
                example: { tokens: [exampleToken] },
              },
            },
          },
          "401": tokensUnauthorized,
          "429": historyRateLimited,
        },
      },
      post: {
        tags: ["tokens"],
        operationId: "tokensCreate",
        summary: "Generate a token. This is the only response that contains it.",
        security: [{ cookieAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name"],
                properties: { name: { type: "string", minLength: 1, maxLength: 64 } },
              },
              example: { name: "CRM sync" },
            },
          },
        },
        responses: {
          "201": {
            description: "Created",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["token", "entry"],
                  properties: {
                    token: { type: "string" },
                    entry: { $ref: "#/components/schemas/ApiToken" },
                  },
                },
                example: { token: "ms_Ab3x…", entry: exampleToken },
              },
            },
          },
          "400": errorResponse("Bad name, or the token limit (20) is reached", {
            code: "INVALID_REQUEST",
            message: "Token name must be 1–64 characters",
          }),
          "401": tokensUnauthorized,
          "403": historyForbidden,
          "429": historyRateLimited,
        },
      },
    },
    "/api/tokens/{id}": {
      delete: {
        tags: ["tokens"],
        operationId: "tokensRevoke",
        summary: "Revoke a token. Calls using it get 401 from then on.",
        security: [{ cookieAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
            example: exampleToken.id,
          },
        ],
        responses: {
          "204": { description: "Revoked" },
          "401": tokensUnauthorized,
          "403": historyForbidden,
          "404": errorResponse("No token with that id", {
            code: "NOT_FOUND",
            message: "No such token",
          }),
          "429": historyRateLimited,
        },
      },
    },
    "/api/usage": {
      get: {
        tags: ["usage"],
        operationId: "usageReport",
        summary:
          "API-token usage in a time range: hourly UTC buckets and outcome counts per token. Only calls made with a valid token are recorded; rows are kept for 90 days.",
        security: [{ cookieAuth: [] }],
        parameters: [
          {
            name: "from",
            in: "query",
            required: true,
            schema: { type: "string", format: "date-time" },
            description: "Start of the range (inclusive)",
          },
          {
            name: "to",
            in: "query",
            required: true,
            schema: { type: "string", format: "date-time" },
            description: "End of the range (exclusive); at most 90 days after `from`",
          },
          {
            name: "tokens",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "Comma-separated token ids (at most 50). Omit for all tokens.",
          },
        ],
        responses: {
          "200": {
            description: "Usage report",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/UsageReport" } },
            },
          },
          "400": errorResponse("Bad range or token list", {
            code: "INVALID_REQUEST",
            message: "The range can be at most 90 days",
          }),
          "401": usageUnauthorized,
          "429": historyRateLimited,
        },
      },
    },
    "/api/auth/session": {
      get: {
        tags: ["auth"],
        operationId: "authSession",
        summary: "Whether this browser is signed in, and whether login is configured",
        security: [{}, { cookieAuth: [] }],
        responses: {
          "200": {
            description: "Session state",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AuthSession" },
                example: { authenticated: true, username: "admin", loginEnabled: true },
              },
            },
          },
        },
      },
    },
    "/api/auth/login": {
      post: {
        tags: ["auth"],
        operationId: "authLogin",
        summary:
          "Sign in as the admin; sets the session cookie. Browser-only: the Origin header must be this site. Limited to 5 attempts per minute per IP.",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["username", "password"],
                properties: { username: { type: "string" }, password: { type: "string" } },
              },
            },
          },
        },
        responses: {
          "204": { description: "Signed in; Set-Cookie carries the session" },
          "401": errorResponse("Wrong username or password", {
            code: "UNAUTHORIZED",
            message: "Wrong username or password",
          }),
          "403": errorResponse("Cross-site request", {
            code: "FORBIDDEN",
            message: "Cross-site request refused",
          }),
          "429": errorResponse("Too many attempts", {
            code: "RATE_LIMITED",
            message: "Too many requests — try again in 60 seconds",
          }),
          "503": errorResponse("ADMIN_USERNAME, ADMIN_PASSWORD or SESSION_SECRET is unset", {
            code: "LOGIN_DISABLED",
            message: "Login isn't configured on this server",
          }),
        },
      },
    },
    "/api/auth/logout": {
      post: {
        tags: ["auth"],
        operationId: "authLogout",
        summary: "Sign out; clears the session cookie",
        security: [],
        responses: {
          "204": { description: "Signed out" },
          "403": errorResponse("Cross-site request", {
            code: "FORBIDDEN",
            message: "Cross-site request refused",
          }),
        },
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
        description:
          "An API token generated in Settings → API tokens (needs the admin login). A wrong or revoked token is always a 401.",
      },
      cookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "__Host-mailsieve_session",
        description: "Set by POST /api/auth/login (browser only)",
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
      HistoryEntry: {
        allOf: [
          { $ref: "#/components/schemas/CheckResult" },
          {
            type: "object",
            required: ["id", "source"],
            properties: {
              id: { type: "string", format: "uuid" },
              source: {
                type: "string",
                enum: ["web", "api"],
                description: "web = signed-in dashboard, api = API-token caller",
              },
            },
          },
        ],
      },
      ApiToken: {
        type: "object",
        required: ["id", "name", "prefix", "createdAt", "lastUsedAt"],
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string", maxLength: 64 },
          prefix: { type: "string", description: "First characters of the token" },
          createdAt: { type: "string", format: "date-time" },
          lastUsedAt: { type: ["string", "null"], format: "date-time" },
        },
      },
      UsageReport: {
        type: "object",
        required: ["from", "to", "tokens", "buckets", "outcomes"],
        properties: {
          from: { type: "string", format: "date-time" },
          to: { type: "string", format: "date-time" },
          tokens: {
            type: "array",
            description: "Active tokens plus revoked tokens with usage in the range",
            items: {
              type: "object",
              required: ["id", "name", "prefix", "revoked", "createdAt", "lastUsedAt"],
              properties: {
                id: { type: "string", format: "uuid" },
                name: { type: "string" },
                prefix: { type: "string" },
                revoked: { type: "boolean" },
                createdAt: { type: "string", format: "date-time" },
                lastUsedAt: { type: ["string", "null"], format: "date-time" },
              },
            },
          },
          buckets: {
            type: "array",
            items: {
              type: "object",
              required: ["hour", "tokenId", "endpoint", "calls", "ok", "errors", "cached"],
              properties: {
                hour: { type: "string", format: "date-time", description: "Start of the UTC hour" },
                tokenId: { type: "string", format: "uuid" },
                endpoint: { type: "string", enum: ["check", "history"] },
                calls: { type: "integer" },
                ok: { type: "integer" },
                errors: { type: "integer" },
                cached: { type: "integer" },
              },
            },
          },
          outcomes: {
            type: "array",
            items: {
              type: "object",
              required: ["tokenId", "endpoint", "outcome", "calls"],
              properties: {
                tokenId: { type: "string", format: "uuid" },
                endpoint: { type: "string", enum: ["check", "history"] },
                outcome: { type: "string", description: '"ok" or an error code' },
                calls: { type: "integer" },
              },
            },
          },
        },
      },
      AuthSession: {
        type: "object",
        required: ["authenticated", "username", "loginEnabled"],
        properties: {
          authenticated: { type: "boolean" },
          username: { type: ["string", "null"] },
          loginEnabled: { type: "boolean" },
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
                  "FORBIDDEN",
                  "RATE_LIMITED",
                  "NOT_FOUND",
                  "UPSTREAM_SECRET",
                  "UPSTREAM_ERROR",
                  "UPSTREAM_TIMEOUT",
                  "UNSUPPORTED_ADDRESS",
                  "INTERNAL",
                  "LOGIN_DISABLED",
                  "INVALID_REQUEST",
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
