import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";

interface CodeBlockProps {
  code: string;
  /** Accessible name of the scrollable region. */
  label: string;
  copyLabel?: string;
  className?: string;
}

/** Monospace block that scrolls inside itself, with a copy button. */
export function CodeBlock({ code, label, copyLabel = "Copy", className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={cn("overflow-hidden rounded-xl bg-muted", className)}>
      <div className="flex justify-end border-b border-border/60 px-1 py-1">
        <Button
          variant="ghost"
          size="xs"
          onClick={() => void copy()}
          aria-label={`${copyLabel}: ${label}`}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span aria-hidden="true">{copied ? "Copied" : copyLabel}</span>
        </Button>
        <span role="status" className="sr-only">
          {copied ? "Copied to clipboard" : ""}
        </span>
      </div>
      <pre
        role="region"
        tabIndex={0}
        aria-label={label}
        className="max-h-80 overflow-auto p-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {code}
      </pre>
    </div>
  );
}
