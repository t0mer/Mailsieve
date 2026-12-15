import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/hooks/useTheme";
import { isThemeMode, THEME_OPTIONS } from "./theme-options";

interface ThemeToggleProps {
  /** Show the "Theme" text next to the icon (expanded sidebar). */
  showLabel?: boolean;
  side?: "top" | "bottom" | "right";
  className?: string;
}

export function ThemeToggle({ showLabel = false, side = "bottom", className }: ThemeToggleProps) {
  const { mode, resolved, setMode } = useTheme();
  const current = THEME_OPTIONS.find((option) => option.value === mode);
  const Icon = mode === "system" ? (resolved === "dark" ? Moon : Sun) : (current?.icon ?? Sun);
  const label = `Theme: ${current?.label ?? "System"}`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={showLabel ? "default" : "icon"}
          aria-label={showLabel ? undefined : label}
          className={className}
        >
          <Icon aria-hidden="true" />
          {showLabel && <span>{label}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="end" className="min-w-36">
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={mode}
          onValueChange={(value) => {
            if (isThemeMode(value)) setMode(value);
          }}
        >
          {THEME_OPTIONS.map(({ value, label: optionLabel, icon: OptionIcon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <OptionIcon aria-hidden="true" />
              {optionLabel}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
