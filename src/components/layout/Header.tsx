import { Settings } from "lucide-react";
import { NavLink } from "react-router";
import { Button } from "@/components/ui/button";
import { useSignedIn } from "@/hooks/useSession";
import { HealthIndicator } from "./HealthIndicator";
import { LogoMark } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

export function Header({ title }: { title: string }) {
  const signedIn = useSignedIn();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:px-6">
      <LogoMark className="shrink-0 text-primary md:hidden" />
      <h1 className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight md:text-lg">
        {title}
      </h1>
      <HealthIndicator />
      <div className="flex items-center gap-1 md:hidden">
        <ThemeToggle />
        {signedIn && (
          <Button variant="ghost" size="icon" asChild>
            <NavLink to="/settings" aria-label="Settings">
              <Settings aria-hidden="true" />
            </NavLink>
          </Button>
        )}
      </div>
    </header>
  );
}
