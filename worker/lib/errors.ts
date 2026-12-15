import type { ApiErrorBody, ApiErrorCode } from "@shared/types";

const STATUS: Record<ApiErrorCode, number> = {
  INVALID_EMAIL: 400,
  INVALID_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  UNSUPPORTED_ADDRESS: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  UPSTREAM_SECRET: 502,
  UPSTREAM_ERROR: 502,
  UPSTREAM_TIMEOUT: 504,
  LOGIN_DISABLED: 503,
};

/** An error that maps 1:1 to the API error envelope. */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly headers: Record<string, string>;

  constructor(code: ApiErrorCode, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = STATUS[code];
    this.headers = headers;
  }

  toBody(): ApiErrorBody {
    return { error: { code: this.code, message: this.message } };
  }
}

export type UpstreamErrorKind =
  "SECRET_NOT_FOUND" | "UPSTREAM_ERROR" | "TIMEOUT" | "UNSUPPORTED" | "INVALID_FORMAT";

/** Failure talking to an upstream provider; converted to an ApiError at the edge. */
export class UpstreamError extends Error {
  readonly kind: UpstreamErrorKind;

  constructor(kind: UpstreamErrorKind, message: string) {
    super(message);
    this.name = "UpstreamError";
    this.kind = kind;
  }

  toApiError(): ApiError {
    switch (this.kind) {
      case "SECRET_NOT_FOUND":
        return new ApiError("UPSTREAM_SECRET", "Could not obtain the upstream request secret");
      case "TIMEOUT":
        return new ApiError("UPSTREAM_TIMEOUT", "Upstream did not respond in time");
      case "INVALID_FORMAT":
        return new ApiError("INVALID_EMAIL", "Upstream rejected the address format");
      case "UNSUPPORTED":
        return new ApiError("UNSUPPORTED_ADDRESS", this.message);
      case "UPSTREAM_ERROR":
        return new ApiError("UPSTREAM_ERROR", `Upstream error: ${this.message}`);
    }
  }
}
