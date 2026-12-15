import { cn } from "cn";

/** Sieve glyph: a funnel with three mesh lines. Decorative; callers provide the accessible name. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn("size-6", className)}
    >
      <path d="M3 4h18l-7 8v6l-4 2v-8L3 4Z" />
      <path d="M7 8h10" />
    </svg>
  );
}
