"use client";

import { useRef, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

import {
  buildThemeCookie,
  parseThemePreference,
  THEME_LABELS,
  THEME_PREFERENCES,
  THEME_SHORT_LABELS,
  type ThemePreference,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

const THEME_ICONS = {
  system: Monitor,
  light: Sun,
  dark: Moon,
} as const;

/** Applies the theme to <html> immediately and remembers it in a cookie. */
function persistThemePreference(preference: ThemePreference) {
  document.documentElement.dataset.theme = preference;
  document.cookie = buildThemeCookie(
    preference,
    window.location.protocol === "https:",
  );
}

export function ThemeSwitcher({
  className,
  initialPreference,
}: {
  className?: string;
  initialPreference: ThemePreference;
}) {
  // On first render <html data-theme> equals the server value, so hydration
  // matches. Later mounts (e.g. the reopened mobile drawer) pick up the
  // choice the user already made on this page.
  const [preference, setPreference] = useState<ThemePreference>(() =>
    typeof document === "undefined"
      ? initialPreference
      : parseThemePreference(document.documentElement.dataset.theme),
  );
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function applyPreference(next: ThemePreference) {
    setPreference(next);
    persistThemePreference(next);
  }

  function handleKeyDown(event: React.KeyboardEvent, index: number) {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;

    if (step === 0) {
      return;
    }

    event.preventDefault();
    const nextIndex =
      (index + step + THEME_PREFERENCES.length) % THEME_PREFERENCES.length;
    applyPreference(THEME_PREFERENCES[nextIndex]);
    optionRefs.current[nextIndex]?.focus();
  }

  return (
    <div
      aria-label="外观主题"
      className={cn(
        "border-border bg-surface-soft grid grid-cols-3 gap-1 rounded-lg border p-1",
        className,
      )}
      role="radiogroup"
    >
      {THEME_PREFERENCES.map((option, index) => {
        const Icon = THEME_ICONS[option];
        const isSelected = preference === option;

        return (
          <button
            aria-checked={isSelected}
            aria-label={THEME_LABELS[option]}
            className={cn(
              "focus-visible:ring-primary-ring flex min-h-9 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2",
              isSelected
                ? "bg-surface text-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            key={option}
            onClick={() => applyPreference(option)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            ref={(element) => {
              optionRefs.current[index] = element;
            }}
            role="radio"
            tabIndex={isSelected ? 0 : -1}
            type="button"
          >
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            <span aria-hidden="true">{THEME_SHORT_LABELS[option]}</span>
          </button>
        );
      })}
    </div>
  );
}
