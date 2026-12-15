import { useSyncExternalStore } from "react";
import { readString, STORAGE_KEYS, writeString } from "@/lib/storage";

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();
let mediaCleanup: (() => void) | null = null;
/** Choice kept in memory only when it couldn't be written to storage. */
let memoryMode: ThemeMode | null = null;

function parseMode(value: string | null): ThemeMode {
  return value === "light" || value === "dark" ? value : "system";
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

export function getThemeMode(): ThemeMode {
  return memoryMode ?? parseMode(readString(STORAGE_KEYS.theme));
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === "system") return systemPrefersDark() ? "dark" : "light";
  return mode;
}

/** Mirrors public/theme-init.js, which applies the same rule before first paint. */
export function applyTheme(mode: ThemeMode = getThemeMode()): void {
  const resolved = resolveTheme(mode);
  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
}

function notify(): void {
  applyTheme();
  for (const listener of listeners) listener();
}

export function setThemeMode(mode: ThemeMode): void {
  memoryMode = writeString(STORAGE_KEYS.theme, mode === "system" ? null : mode) ? null : mode;
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    // Follow the OS setting live (only matters in system mode) and other tabs' changes.
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEYS.theme) {
        memoryMode = null; // another tab changed it: storage is the source of truth again
        notify();
      }
    };
    window.addEventListener("storage", onStorage);
    const mql = typeof window.matchMedia === "function" ? window.matchMedia(DARK_QUERY) : null;
    mql?.addEventListener("change", notify);
    mediaCleanup = () => {
      window.removeEventListener("storage", onStorage);
      mql?.removeEventListener("change", notify);
    };
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      mediaCleanup?.();
      mediaCleanup = null;
    }
  };
}

// The snapshot encodes mode and resolved theme so OS changes re-render system-mode consumers.
function getSnapshot(): `${ThemeMode}:${ResolvedTheme}` {
  const mode = getThemeMode();
  return `${mode}:${resolveTheme(mode)}`;
}

export function useTheme(): {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
} {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => "system:light" as const);
  const [mode, resolved] = snapshot.split(":") as [ThemeMode, ResolvedTheme];
  return { mode, resolved, setMode: setThemeMode };
}
