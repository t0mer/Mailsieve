import { useEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useSidebarState } from "@/hooks/useSidebarState";
import { BottomNav } from "./BottomNav";
import { Header } from "./Header";
import { titleForPath } from "./nav";
import { Sidebar } from "./Sidebar";

export function AppShell() {
  const { pathname } = useLocation();
  const { collapsed, toggle } = useSidebarState();
  const title = titleForPath(pathname);
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);

  useEffect(() => {
    document.title = `${title} · Mailsieve`;
  }, [title]);

  // On client-side navigation, move focus to the new page so screen readers announce it.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <TooltipProvider delayDuration={300}>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <Sidebar collapsed={collapsed} onToggle={toggle} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header title={title} />
          <main
            id="main"
            ref={mainRef}
            tabIndex={-1}
            aria-label={title}
            className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 outline-none md:px-6 md:py-8"
          >
            <Outlet />
          </main>
          <footer className="px-4 pt-2 pb-[calc(5rem+env(safe-area-inset-bottom))] text-center text-xs text-muted-foreground md:px-6 md:pb-6">
            Results provided by mailboxlayer. Check history stays in this browser.
          </footer>
        </div>
      </div>
      <BottomNav />
      <Toaster position="top-center" />
    </TooltipProvider>
  );
}
