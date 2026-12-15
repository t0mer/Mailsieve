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
  "401": errorResponse("An Authorization header was sent but the bearer token is wrong", {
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

const historyUnauthorized = errorResponse("Neither a valid bearer token nor a session", {
  code: "UNAUTHORIZED",
  message: "Sign in or send a valid bearer token",
});

const historyRateLimited = checkResponses["429"];

/** Session callers must send a same-origin Origin header on DELETE. */
const historyForbidden = errorResponse("Cross-site request with the session cookie", {
  code: "FORBIDDEN",
  message: "Cross-site request refused",
});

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
  tags: [{ name: "check" }, { name: "history" }, { name: "auth" }, { name: "meta" }],
  paths: {
    "/api/check": {
      get: {
        tags: ["check"],
        operationId: "checkEmailGet",
        summary: "Check one address",
        security: [{}, { bearerAuth: [] }, { cookieAuth: [] }],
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
        security: [{}, { bearerAuth: [] }, { cookieAuth: [] }],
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
          "Saved checks, newest first (up to 1,000). Checks are saved when made with the API token or while signed in.",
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
          "The API_TOKEN secret. Optional on /api/check (authenticated checks are saved to history); a wrong token is always a 401.",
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
