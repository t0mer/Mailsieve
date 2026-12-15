import type { AuthSession } from "@shared/types";
import { useSyncExternalStore } from "react";
import { apiRequest } from "@/lib/api";

export type SessionState =
  { status: "loading" } | { status: "error"; error: unknown } | ({ status: "ready" } & AuthSession);

let state: SessionState = { status: "loading" };
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: SessionState): void {
  state = next;
  for (const listener of listeners) listener();
}

/** Re-reads the session from the server. Concurrent callers share one request. */
export function refreshSession(): Promise<void> {
  inflight ??= apiRequest<AuthSession>("/api/auth/session")
    .then(
      (session) => set({ status: "ready", ...session }),
      (error: unknown) => set({ status: "error", error }),
    )
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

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
  await refreshSession();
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
