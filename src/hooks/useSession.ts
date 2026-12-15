import type { AuthSession } from "@shared/types";
import { useSyncExternalStore } from "react";
import { apiRequest, onCheckNotSaved } from "@/lib/api";

export type SessionState =
  { status: "loading" } | { status: "error"; error: unknown } | ({ status: "ready" } & AuthSession);

let state: SessionState = { status: "loading" };
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: SessionState): void {
  state = next;
  for (const listener of listeners) listener();
}

let latest = 0;

/** Fetches the session; only the newest request may update the state. */
function fetchSession(): Promise<void> {
  const id = ++latest;
  return apiRequest<AuthSession>("/api/auth/session").then(
    (session) => {
      if (id === latest) set({ status: "ready", ...session });
    },
    (error: unknown) => {
      if (id === latest) set({ status: "error", error });
    },
  );
}

/** Re-reads the session from the server. Concurrent callers share one request. */
export function refreshSession(): Promise<void> {
  inflight ??= fetchSession().finally(() => {
    inflight = null;
  });
  return inflight;
}

// A signed-in check the server didn't save means the session may have ended
// (expired, or signed out in another tab): re-read it so the UI catches up.
onCheckNotSaved(() => {
  if (state.status === "ready" && state.authenticated) void refreshSession();
});

/** Shows the loading state again and re-reads the session (error-state retry). */
export function retrySession(): void {
  set({ status: "loading" });
  void refreshSession();
}

/** Throws the API's error (wrong password, rate limit, login disabled) for the form to show. */
export async function login(username: string, password: string): Promise<void> {
  await apiRequest<null>("/api/auth/login", {
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    },
  });
  // A fresh request: one already in flight may predate the new cookie.
  await fetchSession();
}

export async function logout(): Promise<void> {
  await apiRequest<null>("/api/auth/logout", { init: { method: "POST" } });
  markSignedOut();
}

/** The server said we're not signed in (logout, or a 401 from a protected endpoint). */
export function markSignedOut(): void {
  if (state.status === "ready") set({ ...state, authenticated: false, username: null });
  else void refreshSession();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (state.status === "loading" && !inflight) void refreshSession();
  return () => listeners.delete(listener);
}

const getState = () => state;

export function useSession(): SessionState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/** True only once the server has confirmed a signed-in session. */
export function useSignedIn(): boolean {
  const session = useSession();
  return session.status === "ready" && session.authenticated;
}

/** Test hook: forget the cached session so the next subscriber fetches it again. */
export function resetSession(): void {
  state = { status: "loading" };
  inflight = null;
}
