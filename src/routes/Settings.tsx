import { Eye, EyeOff, RotateCcw, Save } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { THEME_OPTIONS } from "@/components/layout/theme-options";
import { ErrorState } from "@/components/states/ErrorState";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { setThemeMode, useTheme } from "@/hooks/useTheme";
import { resetLocalData } from "@/lib/reset";
import { DEFAULT_SETTINGS, MIN_BULK_DELAY_MS, updateSettings, useSettings } from "@/lib/settings";
import { isStorageAvailable } from "@/lib/storage";

const MAX_BULK_DELAY_MS = 60_000;

function TokenCard() {
  const settings = useSettings();
  const [token, setToken] = useState(settings.apiToken);
  const [visible, setVisible] = useState(false);
  const ids = { token: useId(), help: useId() };
  const saved = settings.apiToken !== "";

  const save = (event: FormEvent) => {
    event.preventDefault();
    updateSettings({ apiToken: token.trim() });
    setToken(token.trim());
    toast.success(token.trim() ? "API token saved" : "API token removed");
  };

  return (
    <Card className="rounded-2xl shadow-sm">
      <CardHeader>
        <CardTitle>
          <h2>API access</h2>
        </CardTitle>
        <CardDescription>
          Only needed when this server sets an <code className="font-mono">API_TOKEN</code>. The
          token is stored in this browser and sent as a bearer token on checks.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.token}>API token</Label>
            <div className="flex gap-2">
              <Input
                id={ids.token}
                type={visible ? "text" : "password"}
                autoComplete="off"
                spellCheck={false}
                value={token}
                onChange={(event) => setToken(event.target.value)}
                aria-describedby={ids.help}
                className="h-10 flex-1 font-mono"
              />
              <Button
                type="button"
                variant="outline"
                size="icon-lg"
                className="size-10"
                onClick={() => setVisible((v) => !v)}
                aria-label={visible ? "Hide token" : "Show token"}
                aria-pressed={visible}
              >
                {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </Button>
            </div>
            <p id={ids.help} className="text-xs text-muted-foreground">
              {saved ? "A token is saved." : "No token saved."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">
              <Save aria-hidden="true" />
              Save token
            </Button>
            {saved && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  updateSettings({ apiToken: "" });
                  setToken("");
                  toast.success("API token removed");
                }}
              >
                Remove token
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function AppearanceCard() {
  const { mode } = useTheme();
  return (
    <Card className="rounded-2xl shadow-sm">
      <CardHeader>
        <CardTitle>
          <h2>Appearance</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Theme</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
              <label
                key={value}
                className="flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors duration-150 has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-2 has-focus-visible:ring-ring"
              >
                <input
                  type="radio"
                  name="theme"
                  value={value}
                  checked={mode === value}
                  onChange={() => setThemeMode(value)}
                  className="size-4 accent-primary"
                />
                <Icon aria-hidden="true" className="size-4" />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      </CardContent>
    </Card>
  );
}

function ChecksCard() {
  const settings = useSettings();
  const [delay, setDelay] = useState(String(settings.bulkDelayMs));
  const [error, setError] = useState<string | null>(null);
  const ids = { delay: useId(), delayHelp: useId(), delayError: useId(), fresh: useId() };

  const save = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(delay);
    if (!Number.isInteger(value) || value < MIN_BULK_DELAY_MS || value > MAX_BULK_DELAY_MS) {
      setError(`Enter a whole number between ${MIN_BULK_DELAY_MS} and ${MAX_BULK_DELAY_MS}.`);
      return;
    }
    setError(null);
    updateSettings({ bulkDelayMs: value });
    toast.success("Bulk delay saved");
  };

  return (
    <Card className="rounded-2xl shadow-sm">
      <CardHeader>
        <CardTitle>
          <h2>Checks</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <form onSubmit={save} noValidate className="flex flex-col gap-1.5">
          <Label htmlFor={ids.delay}>Bulk delay (ms)</Label>
          <div className="flex gap-2">
            <Input
              id={ids.delay}
              type="number"
              inputMode="numeric"
              min={MIN_BULK_DELAY_MS}
              max={MAX_BULK_DELAY_MS}
              step={50}
              value={delay}
              onChange={(event) => {
                setDelay(event.target.value);
                if (error) setError(null);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${ids.delayHelp} ${ids.delayError}` : ids.delayHelp}
              className="h-10 w-36"
            />
            <Button type="submit" variant="outline" className="h-10">
              Save
            </Button>
          </div>
          <p id={ids.delayHelp} className="text-xs text-muted-foreground">
            Pause between addresses in a bulk run. Minimum {MIN_BULK_DELAY_MS}, default{" "}
            {DEFAULT_SETTINGS.bulkDelayMs}.
          </p>
          {error && (
            <p id={ids.delayError} role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
        <div className="flex items-center gap-3">
          <Switch
            id={ids.fresh}
            checked={settings.defaultFresh}
            onCheckedChange={(checked) => updateSettings({ defaultFresh: checked })}
          />
          <Label htmlFor={ids.fresh} className="font-normal">
            Bypass cache by default
          </Label>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Settings() {
  const [storageOk] = useState(isStorageAvailable);
  // Remount the forms after a reset so their local inputs pick up the defaults.
  const [generation, setGeneration] = useState(0);

  return (
    <div className="flex flex-col gap-6">
      {!storageOk && (
        <ErrorState
          title="Settings can't be saved"
          message="This browser is blocking local storage, so changes here only last until you close the page."
        />
      )}
      <div key={generation} className="flex flex-col gap-6">
        <TokenCard />
        <AppearanceCard />
        <ChecksCard />
      </div>
      <Card className="rounded-2xl border-destructive/40 shadow-sm">
        <CardHeader>
          <CardTitle>
            <h2>Local data</h2>
          </CardTitle>
          <CardDescription>
            Removes the saved token, history, theme and preferences from this browser. Nothing is
            stored on the server.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ConfirmDialog
            trigger={
              <Button variant="destructive">
                <RotateCcw aria-hidden="true" />
                Reset all local data
              </Button>
            }
            title="Reset all local data?"
            description="This deletes your check history, saved API token and preferences from this browser. It can't be undone."
            confirmLabel="Reset everything"
            onConfirm={() => {
              resetLocalData();
              setGeneration((n) => n + 1);
              toast.success("Local data reset");
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
