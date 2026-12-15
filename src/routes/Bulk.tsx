import { Ban, Pause, Play, RotateCcw } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router";
import { BulkInput } from "@/components/bulk/BulkInput";
import { BulkResults } from "@/components/bulk/BulkResults";
import { BulkSummary } from "@/components/bulk/BulkSummary";
import { ErrorState } from "@/components/states/ErrorState";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { useBulkRunner } from "@/hooks/useBulkRunner";
import { useCountdown } from "@/hooks/useCountdown";
import { parseEmails } from "@/lib/parse-emails";
import { useSettings } from "@/lib/settings";

export default function Bulk() {
  const settings = useSettings();
  const [text, setText] = useState("");
  const [fresh, setFresh] = useState(settings.defaultFresh);
  const parsed = useMemo(() => parseEmails(text), [text]);
  const runner = useBulkRunner();
  const freshId = useId();
  const progressLabelId = useId();

  const backoffLeft = useCountdown(runner.backoff?.seconds ?? null, runner.backoff?.startedAt ?? 0);
  const active = runner.phase === "running" || runner.phase === "paused";
  const total = runner.items.length;
  const finished = runner.items.filter(
    (item) => item.status === "done" || item.status === "error",
  ).length;
  const remaining = total - finished;
  const percent = total === 0 ? 0 : Math.round((finished / total) * 100);

  const start = () => runner.start(parsed.valid, { delayMs: settings.bulkDelayMs, fresh });

  const statusText =
    runner.phase === "idle"
      ? ""
      : runner.backoff && backoffLeft > 0
        ? `Rate limited — waiting ${runner.backoff.seconds} s before resuming. Checked ${finished} of ${total}.`
        : runner.phase === "done"
          ? `Finished. Checked ${finished} of ${total}.`
          : runner.phase === "paused"
            ? `Paused. Checked ${finished} of ${total}.`
            : runner.phase === "cancelled"
              ? `Cancelled. Checked ${finished} of ${total}; ${remaining} not checked.`
              : runner.phase === "aborted"
                ? `Stopped. Checked ${finished} of ${total}.`
                : `Checked ${finished} of ${total}.`;

  return (
    <div className="flex flex-col gap-6">
      <Card className="rounded-2xl shadow-sm">
        <CardContent className="flex flex-col gap-5">
          <BulkInput value={text} onChange={setText} disabled={active} />
          <BulkSummary parsed={parsed} />

          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Switch id={freshId} checked={fresh} onCheckedChange={setFresh} disabled={active} />
              <Label htmlFor={freshId} className="font-normal">
                Bypass cache
              </Label>
            </div>
            <div className="flex flex-wrap gap-2">
              {!active && (
                <Button onClick={start} disabled={parsed.valid.length === 0}>
                  <Play aria-hidden="true" />
                  {parsed.valid.length === 0
                    ? "Start"
                    : `Check ${parsed.valid.length} ${parsed.valid.length === 1 ? "address" : "addresses"}`}
                </Button>
              )}
              {runner.phase === "running" && (
                <Button variant="outline" onClick={runner.pause} disabled={runner.pausing}>
                  <Pause aria-hidden="true" />
                  {runner.pausing ? "Pausing…" : "Pause"}
                </Button>
              )}
              {runner.phase === "paused" && (
                <Button onClick={runner.resume}>
                  <Play aria-hidden="true" />
                  Resume
                </Button>
              )}
              {active && (
                <Button variant="destructive" onClick={runner.cancel}>
                  <Ban aria-hidden="true" />
                  Cancel
                </Button>
              )}
              {(runner.phase === "cancelled" || runner.phase === "aborted") && remaining > 0 && (
                <Button variant="outline" onClick={runner.resume}>
                  <RotateCcw aria-hidden="true" />
                  Resume remaining {remaining}
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {runner.phase !== "idle" && (
        <section aria-label="Progress" className="flex flex-col gap-2">
          <Progress value={percent} aria-labelledby={progressLabelId} className="h-2" />
          <p id={progressLabelId} aria-live="polite" className="text-sm text-muted-foreground">
            {statusText}
          </p>
          {runner.backoff && backoffLeft > 0 && (
            // Visual countdown kept out of the live region so it isn't announced every second.
            <p
              aria-hidden="true"
              className="text-sm font-medium text-amber-800 dark:text-amber-300"
            >
              Resuming in {backoffLeft} s
            </p>
          )}
        </section>
      )}

      {runner.phase === "aborted" && runner.abortReason && (
        <ErrorState title="The run stopped" message={runner.abortReason}>
          {runner.abortCode === "UNAUTHORIZED" && (
            <Button variant="outline" size="sm" asChild>
              <Link to="/settings">Open Settings</Link>
            </Button>
          )}
        </ErrorState>
      )}

      {total > 0 && <BulkResults items={runner.items} />}
    </div>
  );
}
