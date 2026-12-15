import { NavLink } from "react-router";
import { cn } from "cn";
import { useSignedIn } from "@/hooks/useSession";
import { navItems } from "./nav";

/** Mobile navigation (< 768 px), fixed to the bottom and clear of the home indicator. */
export function BottomNav() {
  const items = navItems(useSignedIn()).filter((item) => item.inBottomNav);
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden"
    >
      <ul className={cn("grid", items.length > 2 ? "grid-cols-4" : "grid-cols-2")}>
        {items.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={to === "/"}
              className="flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current=page]:text-primary"
            >
              <Icon aria-hidden="true" className="size-5" />
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
