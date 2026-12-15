import { ExternalLink, KeyRound, LockOpen } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { cn } from "cn";
import { CodeBlock } from "@/components/CodeBlock";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiRequest, isAbortError } from "@/lib/api";
import { buildCurl, parseSpec, type ApiOperation, type ApiSpec } from "@/lib/openapi";

type SpecState = { status: "loading" } | { status: "error" } | { status: "ready"; spec: ApiSpec };

const METHOD_STYLE: Record<string, string> = {
  GET: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  POST: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  DELETE: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};

/** Renders `backtick` spans from spec descriptions as <code>; everything else stays plain text. */
function InlineCode({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/).map((part, i) =>
        part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
          <code key={i} className="rounded bg-muted px-1 font-mono text-xs">
            {part.slice(1, -1)}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function Operation({ op }: { op: ApiOperation }) {
  const success = op.responses.find((r) => r.status.startsWith("2"));
  const curl = buildCurl(op, window.location.origin, true);

  return (
    <Card className="rounded-2xl shadow-sm" id={op.id}>
      <CardHeader className="gap-2">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <span
            className={cn(
              "rounded-md px-2 py-0.5 font-mono text-xs font-semibold",
              METHOD_STYLE[op.method] ?? "bg-muted",
            )}
          >
            {op.method}
          </span>
          <code className="font-mono text-sm break-all">{op.path}</code>
          {op.bearer ? (
            <Badge variant="outline" className="gap-1">
              <KeyRound aria-hidden="true" />
              {op.tokenRequired ? "Bearer token required" : "Optional bearer token"}
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1">
              <LockOpen aria-hidden="true" />
              Public
            </Badge>
          )}
        </CardTitle>
        <CardDescription>
          <InlineCode text={op.summary} />
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {op.parameters.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Parameters</h3>
            <dl className="flex flex-col gap-2 text-sm">
              {op.parameters.map((p) => (
                <div
                  key={`${p.in}-${p.name}`}
                  className="flex flex-col gap-0.5 rounded-xl border px-3 py-2"
                >
                  <dt className="flex flex-wrap items-center gap-2">
                    <code className="font-mono font-semibold">{p.name}</code>
                    <span className="text-xs text-muted-foreground">
                      {p.in}
                      {p.required ? ", required" : ", optional"}
                    </span>
                  </dt>
                  <dd className="text-muted-foreground">
                    <InlineCode text={p.description} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {op.requestExample !== undefined && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Example request body</h3>
            <CodeBlock
              code={json(op.requestExample)}
              label={`${op.method} ${op.path} request body`}
            />
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">curl</h3>
          <CodeBlock code={curl} label={`curl for ${op.method} ${op.path}`} />
        </section>

        {success?.example !== undefined && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Example response ({success.status})</h3>
            <CodeBlock
              code={json(success.example)}
              label={`${op.method} ${op.path} example response`}
            />
          </section>
        )}

        {op.responses.length > 1 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Responses</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
              {op.responses.map((r) => (
                <div key={r.status} className="contents">
                  <dt className="font-mono font-semibold tabular-nums">{r.status}</dt>
                  <dd className="text-muted-foreground">
                    <InlineCode text={r.description} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </CardContent>
    </Card>
  );
}

function ApiReference() {
  const [state, setState] = useState<SpecState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<unknown>("/api/openapi.json", { signal: controller.signal })
      .then((raw) => setState({ status: "ready", spec: parseSpec(raw) }))
      .catch((error: unknown) => {
        if (!isAbortError(error)) setState({ status: "error" });
      });
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  if (state.status === "loading")
    return <LoadingState label="Loading the API description…" rows={3} />;
  if (state.status === "error") {
    return (
      <ErrorState
        title="Couldn't load the API description"
        message="The OpenAPI document at /api/openapi.json could not be fetched or read."
        onRetry={retry}
      />
    );
  }

  const { spec } = state;
  return (
    <div className="flex flex-col gap-6">
      <Card className="rounded-2xl shadow-sm">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <h2>{spec.title}</h2>
            <Badge variant="secondary">v{spec.version}</Badge>
          </CardTitle>
          <CardDescription>{spec.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>
            Base URL: <code className="font-mono break-all">{window.location.origin}</code>
          </p>
          <p className="text-muted-foreground">
            API calls need a token: generate one in{" "}
            <Link to="/settings" className="text-primary underline underline-offset-4">
              Settings → API tokens
            </Link>
            . Snippets read it from the <code className="font-mono">MAILSIEVE_TOKEN</code>{" "}
            environment variable, so set that first:{" "}
            <code className="font-mono break-all">export MAILSIEVE_TOKEN=…</code>. Checks made with
            a token are saved to History.
          </p>
          <a
            href="/api/openapi.json"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1 text-primary underline-offset-4 hover:underline"
          >
            Raw OpenAPI document
            <ExternalLink aria-hidden="true" className="size-3.5" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </CardContent>
      </Card>

      {spec.operations.map((op) => (
        <Operation key={op.id} op={op} />
      ))}
    </div>
  );
}

// Recharts loads only with the usage tab.
const UsageView = lazy(() => import("./api/UsageView"));

const TABS = [
  { view: null, label: "Reference", to: "/api" },
  { view: "usage", label: "Usage", to: "/api?view=usage" },
] as const;

export default function Api() {
  const [params] = useSearchParams();
  const view = params.get("view") === "usage" ? "usage" : null;
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="API sections">
        <ul className="flex w-fit gap-1 rounded-xl bg-muted p-1">
          {TABS.map((tab) => {
            const current = tab.view === view;
            return (
              <li key={tab.label}>
                <Link
                  to={tab.to}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex h-8 items-center rounded-lg px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    current
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {view === "usage" ? (
        <Suspense fallback={<LoadingState label="Loading API usage…" rows={3} />}>
          <UsageView />
        </Suspense>
      ) : (
        <ApiReference />
      )}
    </div>
  );
}
