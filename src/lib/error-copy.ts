import { ApiError } from "./api";

export interface FriendlyError {
  title: string;
  message: string;
  /** Whether retrying the same request can help. */
  retryable: boolean;
  /** Seconds to wait before retrying (rate limits). */
  retryAfter: number | null;
  /** The session has ended: point the user at the sign-in page. */
  needsSignIn: boolean;
}

/** Maps API errors to user-facing copy. Unknown errors never expose internals. */
export function friendlyError(error: unknown): FriendlyError {
  const base = { retryable: true, retryAfter: null, needsSignIn: false };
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
        needsSignIn: true,
        title: "Signed out",
        message: "Your session has ended. Sign in again to continue.",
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
        message: "The verification service can't check this address format.",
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
    case "INVALID_REQUEST":
      // The server's own message ("Token name must be…", "at most 20 tokens…").
      return { ...base, retryable: false, title: "Not saved", message: error.message };
    case "FORBIDDEN":
      return {
        ...base,
        retryable: false,
        title: "Request refused",
        message: "The server refused this request. Reload the page and try again.",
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
