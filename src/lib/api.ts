import type { ApiErrorBody, ApiErrorCode, CheckResult, HealthResponse } from "@shared/types";

/** Error codes the client can produce on top of the API's own codes. */
export type ClientErrorCode = ApiErrorCode | "NETWORK";

export class ApiError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number;
  /** Seconds from a 429 `Retry-After` header, when present. */
  readonly retryAfter: number | null;

  constructor(code: ClientErrorCode, message: string, status: number, retryAfter: number | null) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== "object" || value === null || !("error" in value)) return false;
  const error = (value as { error: unknown }).error;
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { code?: unknown }).code === "string" &&
    typeof (error as { message?: unknown }).message === "string"
  );
}

function parseRetryAfter(header: string | null): number | null {
  if (header === null) return null;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}

export interface RequestOptions {
  signal?: AbortSignal;
  init?: RequestInit;
  /** Called with a successful response before its body is read. */
  onResponse?: (response: Response) => void;
}

/**
 * Fetches a same-origin API path and returns parsed JSON (null for 204) or
 * throws a typed ApiError. The session cookie rides along same-origin only.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers(options.init?.headers);
  headers.set("Accept", "application/json");

  let response: Response;
  try {
    response = await fetch(path, {
      ...options.init,
      headers,
      credentials: "same-origin",
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("NETWORK", "Could not reach the Mailsieve API.", 0, null);
  }

  if (response.ok) options.onResponse?.(response);
  if (response.status === 204) return null as T;

  let body: unknown = null;
  try {
    body = await response.json();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    // Non-JSON body: handled below.
  }

  if (!response.ok) {
    const retryAfter = parseRetryAfter(response.headers.get("Retry-After"));
    if (isErrorBody(body)) {
      throw new ApiError(body.error.code, body.error.message, response.status, retryAfter);
    }
    throw new ApiError(
      "INTERNAL",
      `Unexpected response (HTTP ${response.status}).`,
      response.status,
      retryAfter,
    );
  }
  if (body === null) {
    throw new ApiError(
      "INTERNAL",
      "The API returned an empty or invalid response.",
      response.status,
      null,
    );
  }
  return body as T;
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/api/health", { signal });
}

export interface CheckOptions {
  fresh?: boolean;
  signal?: AbortSignal;
}

/** Checks one address. When signed in, the server also saves it to history. */
let unsavedListener: (() => void) | null = null;

/** Registers the callback for a check the server didn't save to History. */
export function onCheckNotSaved(listener: (() => void) | null): void {
  unsavedListener = listener;
}

export function checkEmail(email: string, options: CheckOptions = {}): Promise<CheckResult> {
  const params = new URLSearchParams({ email });
  if (options.fresh) params.set("fresh", "1");
  return apiRequest<CheckResult>(`/api/check?${params.toString()}`, {
    signal: options.signal,
    onResponse: (response) => {
      if (response.headers.get("X-Mailsieve-Saved") === "false") unsavedListener?.();
    },
  });
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}
