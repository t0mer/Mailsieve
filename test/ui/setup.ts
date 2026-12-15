import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { resetSession } from "@/hooks/useSession";
import { installMatchMedia } from "./media";

// jsdom lacks ResizeObserver, which Radix (Switch, popper) uses for sizing.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

beforeEach(() => {
  window.scrollTo = () => {};
  installMatchMedia();
  localStorage.clear();
  resetSession();
  document.documentElement.className = "";
  document.documentElement.removeAttribute("style");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
