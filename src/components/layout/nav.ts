import {
  Code2,
  History,
  ListChecks,
  LogIn,
  MailSearch,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  /** Page title shown in the header and the document title. */
  title: string;
  icon: LucideIcon;
  /** Shown in the mobile bottom navigation (Settings lives in the header there). */
  inBottomNav: boolean;
  /** Only shown, and only reachable, when signed in. */
  requiresAuth: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    to: "/",
    label: "Check",
    title: "Check an address",
    icon: MailSearch,
    inBottomNav: true,
    requiresAuth: false,
  },
  {
    to: "/bulk",
    label: "Bulk",
    title: "Bulk check",
    icon: ListChecks,
    inBottomNav: true,
    requiresAuth: true,
  },
  {
    to: "/history",
    label: "History",
    title: "History",
    icon: History,
    inBottomNav: true,
    requiresAuth: true,
  },
  {
    to: "/api",
    label: "API",
    title: "API reference",
    icon: Code2,
    inBottomNav: true,
    requiresAuth: true,
  },
  {
    to: "/settings",
    label: "Settings",
    title: "Settings",
    icon: Settings,
    inBottomNav: false,
    requiresAuth: true,
  },
];

/** Shown in place of the protected items while signed out. */
export const SIGN_IN_ITEM: NavItem = {
  to: "/login",
  label: "Sign in",
  title: "Sign in",
  icon: LogIn,
  inBottomNav: true,
  requiresAuth: false,
};

/** The navigation for the current sign-in state. */
export function navItems(signedIn: boolean): NavItem[] {
  return signedIn
    ? [...NAV_ITEMS]
    : [...NAV_ITEMS.filter((item) => !item.requiresAuth), SIGN_IN_ITEM];
}

export const NOT_FOUND_TITLE = "Page not found";

export function titleForPath(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return [...NAV_ITEMS, SIGN_IN_ITEM].find((item) => item.to === path)?.title ?? NOT_FOUND_TITLE;
}
