import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { retrySession, useSession } from "@/hooks/useSession";

/**
 * Shows `children` only to a signed-in admin; otherwise redirects to /login and
 * comes back afterwards. This gates the interface only: the server enforces
 * access on every protected endpoint.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const session = useSession();
  const { pathname, search } = useLocation();

  if (session.status === "loading") return <LoadingState label="Checking sign-in…" />;
  if (session.status === "error") {
    return (
      <ErrorState
        title="Can't check your sign-in"
        message="Mailsieve couldn't reach the server to confirm you're signed in."
        onRetry={retrySession}
      />
    );
  }
  if (!session.authenticated) {
    const next = encodeURIComponent(`${pathname}${search}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return <>{children}</>;
}
