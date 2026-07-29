import type { Metadata, Viewport } from "next";

import { ToastProvider } from "@/components/ui/toast-provider";
import { APP_DESCRIPTION, APP_NAME } from "@/lib/constants";

import "./globals.css";

export const metadata: Metadata = {
  title: APP_NAME,
  description: APP_DESCRIPTION,
  robots: "noindex, nofollow, noarchive, nosnippet",
};

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#1F6F78",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
