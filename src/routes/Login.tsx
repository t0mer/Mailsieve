import { LogIn } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login, retrySession, useSession } from "@/hooks/useSession";
import { ApiError } from "@/lib/api";
import { safeNextPath } from "@/lib/next-path";

function loginErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "Something went wrong. Please try again.";
  switch (error.code) {
    case "UNAUTHORIZED":
      return "Wrong username or password.";
    case "RATE_LIMITED":
      return `Too many attempts. Try again in ${error.retryAfter ?? 60} seconds.`;
    case "LOGIN_DISABLED":
      return "Login isn't configured on this server.";
    case "NETWORK":
      return "Can't reach Mailsieve. Check your connection and try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}

export default function Login() {
  const session = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const userRef = useRef<HTMLInputElement>(null);
  const ids = { user: useId(), pass: useId(), error: useId() };

  if (session.status === "loading") return <LoadingState label="Checking sign-in…" rows={2} />;
  if (session.status === "error") {
    return (
      <ErrorState
        title="Can't reach Mailsieve"
        message="The sign-in service didn't respond."
        onRetry={retrySession}
      />
    );
  }
  if (session.authenticated) return <Navigate to={next} replace />;
  if (!session.loginEnabled) {
    return (
      <ErrorState
        title="Login isn't configured"
        message="The server owner needs to set ADMIN_USERNAME, ADMIN_PASSWORD and SESSION_SECRET. The Check page works without signing in."
      />
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError("Enter your username and password.");
      userRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
      void navigate(next, { replace: true });
    } catch (err) {
      setError(loginErrorMessage(err));
      setPassword("");
      setBusy(false);
      userRef.current?.focus();
    }
  };

  const describedBy = error ? ids.error : undefined;
  return (
    <Card className="mx-auto w-full max-w-md rounded-2xl shadow-sm">
      <CardHeader>
        <CardTitle>
          <h2>Admin sign-in</h2>
        </CardTitle>
        <CardDescription>
          Signing in unlocks Bulk, History, API and Settings, and saves your checks to history.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(e) => void submit(e)}
          noValidate
          aria-busy={busy}
          className="flex flex-col gap-4"
        >
          {error && (
            <p id={ids.error} role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.user}>Username</Label>
            <Input
              ref={userRef}
              id={ids.user}
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              className="h-10"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.pass}>Password</Label>
            <Input
              id={ids.pass}
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              className="h-10"
            />
          </div>
          <Button type="submit" disabled={busy} className="h-10">
            <LogIn aria-hidden="true" />
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
