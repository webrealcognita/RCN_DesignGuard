import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import InitColorScheme from "@/theme/InitColorScheme";
import ThemeRegistry from "@/theme/ThemeRegistry";
import { tokensToCss } from "@/theme/tokensCss";

export const metadata: Metadata = { title: "RDMS Modules" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
        />
        <style dangerouslySetInnerHTML={{ __html: tokensToCss() }} />
      </head>
      <body>
        <InitColorScheme />
        <ThemeRegistry>{children}</ThemeRegistry>
      </body>
    </html>
  );
}
