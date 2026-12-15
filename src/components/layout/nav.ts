import { Code2, History, ListChecks, MailSearch, Settings, type LucideIcon } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  /** Page title shown in the header and the document title. */
  title: string;
  icon: LucideIcon;
  /** Shown in the mobile bottom navigation (Settings lives in the header there). */
  inBottomNav: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "Check", title: "Check an address", icon: MailSearch, inBottomNav: true },
  { to: "/bulk", label: "Bulk", title: "Bulk check", icon: ListChecks, inBottomNav: true },
  { to: "/history", label: "History", title: "History", icon: History, inBottomNav: true },
  { to: "/api", label: "API", title: "API reference", icon: Code2, inBottomNav: true },
  { to: "/settings", label: "Settings", title: "Settings", icon: Settings, inBottomNav: false },
];

export const NOT_FOUND_TITLE = "Page not found";

export function titleForPath(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return NAV_ITEMS.find((item) => item.to === path)?.title ?? NOT_FOUND_TITLE;
}
