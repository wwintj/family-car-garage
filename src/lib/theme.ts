export const THEME_COOKIE_NAME = "fcg_theme";
export const THEME_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export const THEME_PREFERENCES = ["system", "light", "dark"] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const DEFAULT_THEME_PREFERENCE: ThemePreference = "system";

export const THEME_LABELS: Record<ThemePreference, string> = {
  system: "跟随系统",
  light: "浅色",
  dark: "深色",
};

/** Compact labels for the segmented switcher; THEME_LABELS stays the accessible name. */
export const THEME_SHORT_LABELS: Record<ThemePreference, string> = {
  system: "系统",
  light: "浅色",
  dark: "深色",
};

export const THEME_COLORS = {
  light: "#1F6F78",
  dark: "#0B1015",
} as const;

export function parseThemePreference(
  value: string | null | undefined,
): ThemePreference {
  return (THEME_PREFERENCES as readonly string[]).includes(value ?? "")
    ? (value as ThemePreference)
    : DEFAULT_THEME_PREFERENCE;
}

export function buildThemeCookie(
  preference: ThemePreference,
  secure: boolean,
): string {
  const parts = [
    `${THEME_COOKIE_NAME}=${preference}`,
    "Path=/",
    `Max-Age=${THEME_COOKIE_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
  ];

  if (secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}
