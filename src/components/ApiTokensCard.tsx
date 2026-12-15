import type { ApiTokenInfo } from "@shared/types";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { CodeBlock } from "@/components/CodeBlock";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useApiTokens } from "@/hooks/useApiTokens";
import { friendlyError } from "@/lib/error-copy";
import { formatDate } from "@/lib/format";

const NAME_MAX = 64;

function TokenRow({ token, onRevoke }: { token: ApiTokenInfo; onRevoke: () => void }) {
  return (
    <li className="flex flex-col gap-2 rounded-xl border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium break-words">{token.name}</p>
        <p className="text-xs text-muted-foreground">
          <code className="font-mono">{token.prefix}…</code> · Created {formatDate(token.createdAt)}{" "}
          · Last used {token.lastUsedAt ? formatDate(token.lastUsedAt) : "never"}
        </p>
      </div>
      <ConfirmDialog
        trigger={
          <Button variant="outline" size="sm" className="w-fit" aria-label={`Revoke ${token.name}`}>
            <Trash2 aria-hidden="true" />
            Revoke
          </Button>
        }
        title={`Revoke "${token.name}"?`}
        description="Anything using this token gets 401 errors from now on. This can't be undone."
        confirmLabel="Revoke token"
        onConfirm={onRevoke}
      />
    </li>
  );
}

/** Generate, list and revoke API tokens. A new token is shown once and never stored here. */
export function ApiTokensCard() {
  const { state, reload, create, revoke } = useApiTokens();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; name: string; token: string } | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const ids = { name: useId(), help: useId(), error: useId() };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give the token a name, such as the app that will use it.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const { token, entry } = await create(trimmed);
      setCreated({ id: entry.id, name: entry.name, token });
      setName("");
    } catch (err) {
      setError(friendlyError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const onRevoke = async (token: ApiTokenInfo) => {
    try {
      await revoke(token);
      // The one-time panel must not keep offering a token that no longer works.
      setCreated((c) => (c?.id === token.id ? null : c));
      // The row (and the dialog's trigger) is gone, so give focus a sensible home.
      nameInput.current?.focus();
      toast.success(`Revoked "${token.name}"`);
    } catch (err) {
      toast.error(friendlyError(err).message);
    }
  };

  return (
    <Card className="rounded-2xl shadow-sm">
      <CardHeader>
        <CardTitle>
          <h2>API tokens</h2>
        </CardTitle>
        <CardDescription>
          API calls to <code className="font-mono">/api/check</code> need a token, sent as{" "}
          <code className="font-mono">Authorization: Bearer &lt;token&gt;</code>. Checks made with a
          token are saved to History. A token can also read and clear History.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {/* Announce the new token without reading the secret aloud. */}
        <p role="status" className="sr-only">
          {created ? `Token "${created.name}" created. Copy it now; you won't see it again.` : ""}
        </p>
        {created && (
          // Not a live region: role="alert" would make screen readers read the token itself.
          <Alert role="group" aria-label={`New token ${created.name}`}>
            <KeyRound aria-hidden="true" />
            <AlertTitle>Token &quot;{created.name}&quot; created</AlertTitle>
            <AlertDescription className="flex flex-col gap-3">
              <p>Copy it now — you won&apos;t see it again.</p>
              <CodeBlock code={created.token} label="New API token" className="w-full" />
              <Button
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={() => setCreated(null)}
              >
                Done
              </Button>
            </AlertDescription>
          </Alert>
        )}

        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-1.5">
          <Label htmlFor={ids.name}>Token name</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              ref={nameInput}
              id={ids.name}
              value={name}
              maxLength={NAME_MAX}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${ids.help} ${ids.error}` : ids.help}
              className="h-10 sm:max-w-xs"
            />
            <Button type="submit" className="h-10 w-fit" disabled={busy}>
              <Plus aria-hidden="true" />
              Generate token
            </Button>
          </div>
          <p id={ids.help} className="text-xs text-muted-foreground">
            A label to recognise the token later, such as the app that uses it.
          </p>
          {error && (
            <p id={ids.error} role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </form>

        {state.status === "loading" && <LoadingState label="Loading API tokens…" rows={2} />}
        {state.status === "error" && (
          <ErrorState
            title="Couldn't load API tokens"
            message={friendlyError(state.error).message}
            onRetry={reload}
          />
        )}
        {state.status === "ready" &&
          (state.tokens.length === 0 ? (
            <EmptyState
              icon={KeyRound}
              title="No tokens yet"
              description="Generate a token to call the API from scripts or other apps."
              className="py-6"
            />
          ) : (
            <ul aria-label="API tokens" className="flex flex-col gap-2">
              {state.tokens.map((token) => (
                <TokenRow key={token.id} token={token} onRevoke={() => void onRevoke(token)} />
              ))}
            </ul>
          ))}
      </CardContent>
    </Card>
  );
}
