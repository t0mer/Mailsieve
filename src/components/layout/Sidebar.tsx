import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { NavLink } from "react-router";
import { useSignedIn } from "@/hooks/useSession";
import { useSignOut } from "@/hooks/useSignOut";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LogoMark } from "./Logo";
import { navItems } from "./nav";
import { ThemeToggle } from "./ThemeToggle";

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

/** Tablet and desktop navigation. Hidden below 768 px, where BottomNav takes over. */
export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const signedIn = useSignedIn();
  const signOut = useSignOut();

  return (
    <aside
      data-collapsed={collapsed}
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-out md:flex",
        collapsed ? "w-16" : "w-60",
      )}
    >
      <div className={cn("flex h-14 items-center gap-2 px-3", collapsed && "justify-center px-0")}>
        <LogoMark className="text-sidebar-primary" />
        {!collapsed && <span className="text-base font-semibold tracking-tight">Mailsieve</span>}
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-2">
        <ul className="flex flex-col gap-1">
          {navItems(signedIn).map(({ to, label, icon: Icon }) => {
            const link = (
              <NavLink
                to={to}
                end={to === "/"}
                // Static className: Radix's Slot (tooltip trigger) can't merge NavLink's function form.
                className={cn(
                  "flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium text-sidebar-foreground/80 transition-colors duration-150 outline-none hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground",
                  collapsed && "justify-center px-0",
                )}
              >
                <Icon aria-hidden="true" className="size-5 shrink-0" />
                <span className={cn(collapsed && "sr-only")}>{label}</span>
              </NavLink>
            );
            return (
              <li key={to}>
                {collapsed ? (
                  <Tooltip>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right">{label}</TooltipContent>
                  </Tooltip>
                ) : (
                  link
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div
        className={cn(
          "flex gap-1 border-t border-sidebar-border p-2",
          collapsed ? "flex-col items-center" : "items-center justify-between",
        )}
      >
        <ThemeToggle showLabel={!collapsed} side={collapsed ? "right" : "top"} />
        {signedIn && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" onClick={signOut} aria-label="Sign out">
                <LogOut aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Sign out</TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggle}
              aria-label={toggleLabel}
              aria-expanded={!collapsed}
            >
              <ToggleIcon aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">{toggleLabel}</TooltipContent>
        </Tooltip>
      </div>
    </aside>
  );
}
