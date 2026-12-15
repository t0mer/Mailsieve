/** Minimal, defensive reader for the parts of /api/openapi.json the API view renders. */

export interface ApiParameter {
  name: string;
  in: string;
  required: boolean;
  description: string;
  example: unknown;
}

export interface ApiResponse {
  status: string;
  description: string;
  example: unknown;
}

export interface ApiOperation {
  id: string;
  method: string;
  path: string;
  summary: string;
  description: string;
  parameters: ApiParameter[];
  requestExample: unknown;
  responses: ApiResponse[];
  /** Accepts a bearer token. */
  bearer: boolean;
  /** The token is required (no anonymous `{}` entry in `security`). */
  tokenRequired: boolean;
}

export interface ApiSpec {
  title: string;
  version: string;
  description: string;
  operations: ApiOperation[];
}

type Obj = Record<string, unknown>;
const METHODS = ["get", "post", "put", "patch", "delete", "options"] as const;

function obj(value: unknown): Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : {};
}
function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function jsonExample(content: unknown): unknown {
  return obj(obj(content)["application/json"]).example;
}

/** Operations with these tags work only from the signed-in browser, so the API view hides them. */
export const BROWSER_ONLY_TAGS: ReadonlySet<string> = new Set(["auth", "tokens", "usage"]);

/** Throws if the document isn't an OpenAPI object; tolerates missing optional parts. */
export function parseSpec(raw: unknown): ApiSpec {
  const doc = obj(raw);
  if (typeof doc.openapi !== "string" || typeof doc.paths !== "object" || doc.paths === null) {
    throw new Error("Not an OpenAPI document");
  }
  const info = obj(doc.info);
  const operations: ApiOperation[] = [];

  for (const [path, item] of Object.entries(obj(doc.paths))) {
    for (const method of METHODS) {
      const op = obj(obj(item)[method]);
      if (Object.keys(op).length === 0) continue;
      // Sign-in endpoints are for the dashboard itself, not for API callers.
      if (arr(op.tags).some((t) => typeof t === "string" && BROWSER_ONLY_TAGS.has(t))) continue;
      operations.push({
        id: str(op.operationId) || `${method}-${path}`,
        method: method.toUpperCase(),
        path,
        summary: str(op.summary),
        description: str(op.description),
        parameters: arr(op.parameters).map((p) => {
          const param = obj(p);
          return {
            name: str(param.name),
            in: str(param.in),
            required: param.required === true,
            description: str(param.description),
            example: param.example ?? obj(param.schema).example,
          };
        }),
        requestExample: jsonExample(obj(op.requestBody).content),
        responses: Object.entries(obj(op.responses)).map(([status, r]) => ({
          status,
          description: str(obj(r).description),
          example: jsonExample(obj(r).content),
        })),
        bearer: arr(op.security).some((s) => "bearerAuth" in obj(s)),
        tokenRequired:
          arr(op.security).length > 0 &&
          !arr(op.security).some((s) => Object.keys(obj(s)).length === 0),
      });
    }
  }

  return {
    title: str(info.title),
    version: str(info.version),
    description: str(info.description),
    operations,
  };
}

/** POSIX single-quote escaping for copy-paste-safe shell snippets. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * curl command for an operation against `origin`, filled from the spec's examples.
 * The token is referenced as $MAILSIEVE_TOKEN so it's never shown on screen.
 */
export function buildCurl(op: ApiOperation, origin: string, withToken: boolean): string {
  let path = op.path;
  for (const param of op.parameters) {
    if (param.in === "path" && param.example !== undefined) {
      path = path.replace(`{${param.name}}`, encodeURIComponent(String(param.example)));
    }
  }
  const url = new URL(path, origin);
  for (const param of op.parameters) {
    if (param.in === "query" && param.required && param.example !== undefined) {
      url.searchParams.set(param.name, String(param.example));
    }
  }
  const parts = ["curl -sS"];
  if (op.method !== "GET") parts.push(`-X ${op.method}`);
  if (withToken && op.bearer) parts.push(`-H "Authorization: Bearer $MAILSIEVE_TOKEN"`);
  if (op.requestExample !== undefined) {
    parts.push(`-H 'Content-Type: application/json'`);
    parts.push(`-d ${shellQuote(JSON.stringify(op.requestExample))}`);
  }
  parts.push(shellQuote(url.toString()));
  // Short commands stay on one line; longer ones wrap with shell continuations.
  return parts.length <= 2 ? parts.join(" ") : parts.join(" \\\n  ");
}
