import {
  Ban,
  CircleCheck,
  CircleHelp,
  CircleX,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { Verdict } from "@shared/types";

export interface VerdictMeta {
  label: string;
  icon: LucideIcon;
  /** Badge colours: AA text contrast in both themes. Colour is never the only signal. */
  badge: string;
  /** Accent used for the score bar fill. */
  bar: string;
}

export const VERDICT_META: Record<Verdict, VerdictMeta> = {
  deliverable: {
    label: "Deliverable",
    icon: CircleCheck,
    badge:
      "bg-emerald-100 text-emerald-800 ring-emerald-700/20 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-400/30",
    bar: "bg-emerald-600 dark:bg-emerald-400",
  },
  undeliverable: {
    label: "Undeliverable",
    icon: CircleX,
    badge:
      "bg-red-100 text-red-800 ring-red-700/20 dark:bg-red-950 dark:text-red-300 dark:ring-red-400/30",
    bar: "bg-red-600 dark:bg-red-400",
  },
  risky: {
    label: "Risky",
    icon: TriangleAlert,
    badge:
      "bg-amber-100 text-amber-900 ring-amber-700/25 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-400/30",
    bar: "bg-amber-500 dark:bg-amber-400",
  },
  invalid: {
    label: "Invalid",
    icon: Ban,
    badge:
      "bg-red-100 text-red-800 ring-red-700/20 dark:bg-red-950 dark:text-red-300 dark:ring-red-400/30",
    bar: "bg-red-600 dark:bg-red-400",
  },
  unknown: {
    label: "Unknown",
    icon: CircleHelp,
    badge:
      "bg-zinc-100 text-zinc-700 ring-zinc-600/20 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-400/30",
    bar: "bg-zinc-500 dark:bg-zinc-400",
  },
};

export const VERDICT_ORDER: readonly Verdict[] = [
  "deliverable",
  "risky",
  "unknown",
  "undeliverable",
  "invalid",
];
