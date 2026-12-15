import { useState } from "react";
import { readString, STORAGE_KEYS, writeString } from "@/lib/storage";
import { DESKTOP_QUERY, useMediaQuery } from "./useMediaQuery";

/**
 * Desktop (≥ 1024 px): collapsed state is persisted in localStorage.
 * Tablet (768–1023 px): always starts as an icon rail; expanding is per-session only.
 */
export function useSidebarState(): { collapsed: boolean; toggle: () => void } {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [desktopCollapsed, setDesktopCollapsed] = useState(
    () => readString(STORAGE_KEYS.sidebarCollapsed) === "true",
  );
  const [tabletExpanded, setTabletExpanded] = useState(false);

  if (isDesktop) {
    return {
      collapsed: desktopCollapsed,
      toggle: () => {
        const next = !desktopCollapsed;
        setDesktopCollapsed(next);
        writeString(STORAGE_KEYS.sidebarCollapsed, String(next));
      },
    };
  }
  return { collapsed: !tabletExpanded, toggle: () => setTabletExpanded((value) => !value) };
}
