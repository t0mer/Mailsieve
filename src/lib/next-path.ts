/**
 * Where to go after signing in. Only same-site paths are allowed, so a crafted
 * `?next=` can't send the user to another site (`//evil.example`, `/\evil`).
 */
export function safeNextPath(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return "/";
  }
  if (next === "/login" || next.startsWith("/login?") || next.startsWith("/login/")) return "/";
  return next;
}
