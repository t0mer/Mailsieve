import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ResultCard } from "@/components/ResultCard";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { HistoryEntry } from "@/hooks/useHistory";
import { checkEmail, isAbortError } from "@/lib/api";
import { friendlyError } from "@/lib/error-copy";

interface HistoryDetailSheetProps {
  entry: HistoryEntry | null;
  onClose: () => void;
  /** Called after a successful re-check; resolves to whether History gained a new entry. */
  onRechecked: (email: string) => Promise<boolean>;
  onDelete: (entry: HistoryEntry) => void;
  /** Element to focus on close (the row that opened the sheet). Radix only restores to its own Trigger. */
  returnFocusTo: () => HTMLElement | null;
}

export function HistoryDetailSheet({
  entry,
  onClose,
  onRechecked,
  onDelete,
  returnFocusTo,
}: HistoryDetailSheetProps) {
  const [checking, setChecking] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const recheck = async (email: string) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setChecking(true);
    try {
      await checkEmail(email, { fresh: true, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (await onRechecked(email)) toast.success("Re-checked and added to history");
      else toast.warning("Re-checked, but the result wasn't saved to history");
    } catch (error) {
      if (!isAbortError(error)) toast.error(friendlyError(error).message);
    } finally {
      if (controllerRef.current === controller) setChecking(false);
    }
  };

  return (
    <Sheet
      open={entry !== null}
      onOpenChange={(open) => {
        if (!open) {
          controllerRef.current?.abort();
          setChecking(false);
          onClose();
        }
      }}
    >
      <SheetContent
        className="w-full overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = returnFocusTo();
          // The opener is gone if its entry was deleted: fall back to the page.
          (target?.isConnected ? target : document.getElementById("main"))?.focus();
        }}
      >
        <SheetHeader>
          <SheetTitle>Check details</SheetTitle>
          <SheetDescription className="break-all">{entry?.email}</SheetDescription>
        </SheetHeader>
        {entry && (
          <div className="flex flex-col gap-3 px-4" aria-busy={checking}>
            {checking && (
              <p role="status" className="text-sm text-muted-foreground">
                Re-checking…
              </p>
            )}
            <ResultCard result={entry} onCheck={(email) => void recheck(email)} showRecheck />
          </div>
        )}
        <SheetFooter>
          {entry && (
            <Button
              variant="destructive"
              onClick={() => {
                // Closing via the `entry` prop doesn't fire onOpenChange, so cancel here.
                controllerRef.current?.abort();
                setChecking(false);
                onDelete(entry);
              }}
            >
              <Trash2 aria-hidden="true" />
              Delete entry
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
