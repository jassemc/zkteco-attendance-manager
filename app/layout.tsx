import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { THEME_INIT_SCRIPT } from "@/components/ThemeToggle";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ZKTeco users",
  description: "Browse, filter and rename users on the ZKTeco fingerprint scanner",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // No data-theme by default: absent means "follow the system". The inline
    // script below stamps one only when an explicit choice is stored.
    // suppressHydrationWarning because that script changes <html> before React
    // hydrates, which React would otherwise report as a mismatch.
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Runs synchronously during HTML parsing, so the stored theme is
            applied before the first paint — no flash of the wrong theme. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  ); 
}
