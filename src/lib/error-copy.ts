import { ApiError } from "./api";

export interface FriendlyError {
  title: string;
  message: string;
  /** Whether retrying the same request can help. */
  retryable: boolean;
  /** Seconds to wait before retrying (rate limits). */
  retryAfter: number | null;
  /** Points the user at Settings (missing/wrong token). */
  needsToken: boolean;
}

/** Maps API errors to user-facing copy. Unknown errors never expose internals. */
export function friendlyError(error: unknown): FriendlyError {
  const base = { retryable: true, retryAfter: null, needsToken: false };
  if (!(error instanceof ApiError)) {
    return {
      ...base,
      title: "Something went wrong",
      message: "An unexpected error occurred. Please try again.",
    };
  }
  switch (error.code) {
    case "INVALID_EMAIL":
      return {
        ...base,
        retryable: false,
        title: "Invalid address",
        message: "That doesn't look like a valid email address.",
      };
    case "UNAUTHORIZED":
      return {
        ...base,
        retryable: false,
        needsToken: true,
        title: "API token required",
        message: "This server needs an API token. Add it in Settings, then try again.",
      };
    case "RATE_LIMITED": {
      const seconds = error.retryAfter ?? 60;
      return {
        ...base,
        retryAfter: seconds,
        title: "Too many checks",
        message: `Too many checks — try again in ${seconds} s.`,
      };
    }
    case "UNSUPPORTED_ADDRESS":
      return {
        ...base,
        retryable: false,
        title: "Address not supported",
        message:
          "The verification service can't check this address format (for example, plus-addressing like name+tag@example.com).",
      };
    case "UPSTREAM_TIMEOUT":
      return {
        ...base,
        title: "Verification timed out",
        message: "The verification service took too long to respond. Try again in a moment.",
      };
    case "UPSTREAM_SECRET":
    case "UPSTREAM_ERROR":
      return {
        ...base,
        title: "Verification service problem",
        message: "The verification service couldn't complete the check. Try again shortly.",
      };
    case "NETWORK":
      return {
        ...base,
        title: "Can't reach Mailsieve",
        message: "Check your connection and try again.",
      };
    default:
      return {
        ...base,
        title: "Something went wrong",
        message: "The server hit an unexpected error. Please try again.",
      };
  }
}
