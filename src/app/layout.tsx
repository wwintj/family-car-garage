import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";

import { ToastProvider } from "@/components/ui/toast-provider";
import { APP_DESCRIPTION, APP_NAME } from "@/lib/constants";
import {
  parseThemePreference,
  THEME_COLORS,
  THEME_COOKIE_NAME,
} from "@/lib/theme";

import "./globals.css";

export const metadata: Metadata = {
  title: APP_NAME,
  description: APP_DESCRIPTION,
  robots: "noindex, nofollow, noarchive, nosnippet",
  // M12: installable as an app (manifest.ts); no offline data.
  appleWebApp: { capable: true, title: "家庭车库", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const theme = parseThemePreference(cookieStore.get(THEME_COOKIE_NAME)?.value);

  return (
    <html data-theme={theme} lang="zh-CN">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
