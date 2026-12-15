import { useSyncExternalStore } from "react";
import { readJson, writeJson } from "./storage";

export interface LocalStore<T> {
  get(): T;
  set(next: T | ((current: T) => T)): void;
  subscribe(listener: () => void): () => void;
  /** React hook returning the current value. */
  use(): T;
  /** Drops the in-memory copy so the next read comes from localStorage (tests, reset). */
  reload(): void;
}

/**
 * A localStorage-backed store with an in-memory snapshot (stable identity for
 * useSyncExternalStore) that also follows writes from other tabs.
 * `sanitize` turns untrusted stored JSON into a valid value.
 */
export function createLocalStore<T>(key: string, sanitize: (raw: unknown) => T): LocalStore<T> {
  const listeners = new Set<() => void>();
  let cache: { value: T } | null = null;

  const get = () => {
    cache ??= { value: sanitize(readJson<unknown>(key, null)) };
    return cache.value;
  };

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) {
      cache = null;
      emit();
    }
  };

  const store: LocalStore<T> = {
    get,
    set(next) {
      const value = typeof next === "function" ? (next as (current: T) => T)(get()) : next;
      cache = { value };
      writeJson(key, value);
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) window.removeEventListener("storage", onStorage);
      };
    },
    use() {
      return useSyncExternalStore(store.subscribe, get, get);
    },
    reload() {
      cache = null;
      emit();
    },
  };
  return store;
}
