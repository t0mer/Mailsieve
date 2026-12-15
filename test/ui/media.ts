/**
 * Controllable matchMedia for jsdom. Supports `(prefers-color-scheme: dark)` and
 * `(min-width: Npx)` queries against a fake viewport.
 */
type Listener = (event: MediaQueryListEvent) => void;

const state = { width: 1280, dark: false };
const lists = new Set<{ query: string; listeners: Set<Listener> }>();

function evaluate(query: string): boolean {
  if (query.includes("prefers-color-scheme: dark")) return state.dark;
  const min = /min-width:\s*(\d+)px/.exec(query);
  if (min?.[1]) return state.width >= Number(min[1]);
  return false;
}

export function installMatchMedia(initial: Partial<typeof state> = {}): void {
  state.width = initial.width ?? 1280;
  state.dark = initial.dark ?? false;
  lists.clear();
  window.matchMedia = (query: string): MediaQueryList => {
    const entry = { query, listeners: new Set<Listener>() };
    lists.add(entry);
    return {
      get matches() {
        return evaluate(query);
      },
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: Listener) => entry.listeners.add(listener),
      removeEventListener: (_type: string, listener: Listener) => entry.listeners.delete(listener),
      addListener: (listener: Listener) => entry.listeners.add(listener),
      removeListener: (listener: Listener) => entry.listeners.delete(listener),
      dispatchEvent: () => true,
    } as unknown as MediaQueryList;
  };
}

/** Changes the fake environment and fires `change` on every list. */
export function setMedia(next: Partial<typeof state>): void {
  Object.assign(state, next);
  for (const { query, listeners } of lists) {
    const event = { matches: evaluate(query), media: query } as MediaQueryListEvent;
    for (const listener of listeners) listener(event);
  }
}
