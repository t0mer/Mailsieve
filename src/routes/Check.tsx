import { Loader2, MailSearch, Search } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import type { CheckResult } from "@shared/types";
import { isValidEmail, MAX_EMAIL_LENGTH } from "@shared/types";
import { ResultCard } from "@/components/ResultCard";
import { SieveLoader } from "@/components/SieveLoader";
import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSession } from "@/hooks/useSession";
import { VERDICT_META } from "@/lib/verdict-meta";
import { useCountdown } from "@/hooks/useCountdown";
import { checkEmail, isAbortError } from "@/lib/api";
import { friendlyError, type FriendlyError } from "@/lib/error-copy";
import { useSettings } from "@/lib/settings";

const EXAMPLE_EMAILS = ["postmaster@gmail.com", "someone@example.com"] as const;

type CheckState =
  | { status: "idle" }
  | { status: "loading"; email: string }
  | { status: "success"; result: CheckResult }
  | { status: "error"; email: string; error: FriendlyError; at: number };

export default function Check() {
  const session = useSession();
  const signedOut = session.status === "ready" && !session.authenticated;
  const settings = useSettings();
  const [email, setEmail] = useState("");
  const [fresh, setFresh] = useState(settings.defaultFresh);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [state, setState] = useState<CheckState>({ status: "idle" });
  const controllerRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const ids = { input: useId(), error: useId(), fresh: useId(), result: useId() };

  const [runId, setRunId] = useState(0);
  const remaining = useCountdown(
    state.status === "error" ? state.error.retryAfter : null,
    state.status === "error" ? state.at : 0,
  );

  // Abort any in-flight check when leaving the view.
  useEffect(() => () => controllerRef.current?.abort(), []);

  const run = async (raw: string) => {
    const value = raw.trim();
    if (!isValidEmail(value)) {
      setValidationError(
        value.length === 0
          ? "Enter an email address."
          : value.length > MAX_EMAIL_LENGTH
            ? `Addresses can be at most ${MAX_EMAIL_LENGTH} characters.`
            : "Enter a valid email address, like name@example.com.",
      );
      inputRef.current?.focus();
      return;
    }
    setValidationError(null);
    setEmail(value);

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRunId((id) => id + 1);
    setState({ status: "loading", email: value });

    try {
      const result = await checkEmail(value, { fresh, signal: controller.signal });
      if (controller.signal.aborted) return;
      // The server saves it to history when signed in.
      setState({ status: "success", result });
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) return;
      setState({ status: "error", email: value, error: friendlyError(error), at: Date.now() });
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void run(email);
  };

  const loading = state.status === "loading";

  return (
    <div className="flex flex-col gap-6">
      <Card className="rounded-2xl shadow-sm">
        <CardContent>
          <form noValidate onSubmit={onSubmit} aria-busy={loading} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor={ids.input}>Email address</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  ref={inputRef}
                  id={ids.input}
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="name@example.com"
                  value={email}
                  maxLength={MAX_EMAIL_LENGTH + 10}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  aria-invalid={validationError ? true : undefined}
                  aria-describedby={validationError ? ids.error : undefined}
                  className="h-10 flex-1 text-base"
                />
                {/* Stays enabled while loading: submitting again cancels the running check. */}
                <Button type="submit" size="lg" className="h-10 px-5">
                  {loading ? (
                    <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
                  ) : (
                    <Search aria-hidden="true" />
                  )}
                  Check
                </Button>
              </div>
              {validationError && (
                <p id={ids.error} role="alert" className="text-sm text-destructive">
                  {validationError}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Switch id={ids.fresh} checked={fresh} onCheckedChange={setFresh} />
                <Label htmlFor={ids.fresh} className="font-normal">
                  Bypass cache
                </Label>
              </div>
              {signedOut && (
                <p className="text-sm text-muted-foreground">
                  Checks aren&apos;t saved.{" "}
                  <Link to="/login" className="text-primary underline underline-offset-4">
                    Sign in
                  </Link>{" "}
                  to keep a history.
                </p>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* One always-mounted live region so the outcome of every check is announced. */}
      <p role="status" className="sr-only">
        {state.status === "loading"
          ? "Checking address…"
          : state.status === "success"
            ? `${VERDICT_META[state.result.verdict].label}: ${state.result.reason}`
            : ""}
      </p>

      {state.status === "idle" && (
        <EmptyState
          icon={MailSearch}
          title="Check whether an address really exists"
          description="Mailsieve runs the address through four filters (format, domain, mail servers and the mailbox itself) and tells you whether mail will get through."
          action={EXAMPLE_EMAILS.map((example) => (
            <Button
              key={example}
              variant="outline"
              size="sm"
              className="rounded-full font-mono"
              onClick={() => {
                setEmail(example);
                void run(example);
              }}
            >
              {example}
            </Button>
          ))}
        />
      )}

      {(state.status === "loading" || state.status === "success") && (
        <section aria-labelledby={ids.result} className="flex flex-col gap-4">
          <h2 id={ids.result} className="sr-only">
            Result
          </h2>
          <SieveLoader key={runId} result={state.status === "success" ? state.result : null} />
          {state.status === "success" && (
            <ResultCard result={state.result} onCheck={(next) => void run(next)} />
          )}
        </section>
      )}

      {state.status === "error" && (
        <ErrorState
          title={state.error.title}
          message={
            state.error.retryAfter !== null && remaining > 0 ? (
              <>
                {/* The ticking number is visual only; the alert is announced once. */}
                <span aria-hidden="true">Too many checks — try again in {remaining} s.</span>
                <span className="sr-only">
                  Too many checks — try again in {state.error.retryAfter} seconds.
                </span>
              </>
            ) : state.error.retryAfter !== null ? (
              "You can try again now."
            ) : (
              state.error.message
            )
          }
          onRetry={state.error.retryable ? () => void run(state.email) : undefined}
          retryDisabled={remaining > 0}
        >
          {state.error.needsSignIn && (
            <Button variant="outline" size="sm" asChild>
              <Link to="/login">Sign in</Link>
            </Button>
          )}
        </ErrorState>
      )}
    </div>
  );
}
