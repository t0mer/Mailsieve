import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTheme } from "@/hooks/useTheme";
import { installMatchMedia, setMedia } from "./media";

const isDark = () => document.documentElement.classList.contains("dark");

describe("useTheme", () => {
  it("defaults to system mode and follows the OS preference live", () => {
    installMatchMedia({ dark: false });
    const { result } = renderHook(() => useTheme());
    expect(result.current.mode).toBe("system");
    expect(result.current.resolved).toBe("light");

    act(() => setMedia({ dark: true }));
    expect(result.current.resolved).toBe("dark");
    expect(isDark()).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");

    act(() => setMedia({ dark: false }));
    expect(result.current.resolved).toBe("light");
    expect(isDark()).toBe(false);
  });

  it("persists an explicit choice and ignores the OS while it is set", () => {
    installMatchMedia({ dark: false });
    const { result } = renderHook(() => useTheme());

    act(() => result.current.setMode("dark"));
    expect(localStorage.getItem("mailsieve-theme")).toBe("dark");
    expect(result.current.mode).toBe("dark");
    expect(isDark()).toBe(true);

    act(() => setMedia({ dark: false }));
    expect(isDark()).toBe(true);

    act(() => result.current.setMode("system"));
    expect(localStorage.getItem("mailsieve-theme")).toBeNull();
    expect(result.current.resolved).toBe("light");
    expect(isDark()).toBe(false);
  });

  it("reads a stored preference on mount", () => {
    localStorage.setItem("mailsieve-theme", "light");
    installMatchMedia({ dark: true });
    const { result } = renderHook(() => useTheme());
    expect(result.current.mode).toBe("light");
    expect(result.current.resolved).toBe("light");
  });

  it("treats a corrupt stored value as system", () => {
    localStorage.setItem("mailsieve-theme", "purple");
    installMatchMedia({ dark: true });
    const { result } = renderHook(() => useTheme());
    expect(result.current.mode).toBe("system");
    expect(result.current.resolved).toBe("dark");
  });
});
