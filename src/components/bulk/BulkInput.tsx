import { FileUp, Upload } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BULK_MAX } from "@/lib/parse-emails";

export const MAX_FILE_BYTES = 1024 * 1024;
const ACCEPT = ".txt,.csv,text/plain,text/csv";

function isAcceptedFile(file: File): boolean {
  return /\.(txt|csv)$/i.test(file.name) || file.type === "text/plain" || file.type === "text/csv";
}

interface BulkInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}

export function BulkInput({ value, onChange, disabled }: BulkInputProps) {
  const ids = { text: useId(), help: useId(), fileError: useId() };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const addFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const chunks: string[] = [];
    for (const file of Array.from(files)) {
      if (!isAcceptedFile(file)) {
        setFileError(`${file.name} isn't a .txt or .csv file.`);
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setFileError(`${file.name} is larger than 1 MB.`);
        return;
      }
      chunks.push(await file.text());
    }
    setFileError(null);
    onChange([value.trimEnd(), ...chunks].filter(Boolean).join("\n"));
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) void addFiles(event.dataTransfer.files);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.text}>Addresses</Label>
        <Textarea
          id={ids.text}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          rows={8}
          spellCheck={false}
          autoCapitalize="none"
          placeholder={"alice@example.com\nbob@example.org; carol@example.net"}
          aria-describedby={ids.help}
          className="min-h-40 font-mono text-sm"
        />
        <p id={ids.help} className="text-xs text-muted-foreground">
          One per line, or separated by commas or semicolons. Up to {BULK_MAX} addresses per run.
        </p>
      </div>

      {/* Drag-and-drop is a pointer-only shortcut; the "Choose file" button inside is the keyboard path. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- see above */}
      <div
        role="group"
        aria-label="File upload"
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors duration-150",
          dragging ? "border-primary bg-primary/5" : "border-border",
          disabled && "opacity-60",
        )}
      >
        <Upload aria-hidden="true" className="size-6 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Drop a .txt or .csv file here, or</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
          aria-describedby={fileError ? ids.fileError : undefined}
        >
          <FileUp aria-hidden="true" />
          Choose file
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPT}
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            void addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        {fileError && (
          <p id={ids.fileError} role="alert" className="text-sm text-destructive">
            {fileError}
          </p>
        )}
      </div>
    </div>
  );
}
