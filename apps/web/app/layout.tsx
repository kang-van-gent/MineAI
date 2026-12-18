import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { Toaster } from "@/components/toaster";
import { PrefsProvider } from "@/lib/prefs";
import { LANG_COOKIE, pickLang, pickTheme, THEME_COOKIE } from "@/lib/prefs-shared";
import "./globals.css";

export const metadata: Metadata = { title: "AI Company OS", description: "Owner console for an AI-run company" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  const lang = pickLang(jar.get(LANG_COOKIE)?.value, head.get("accept-language"));
  const theme = pickTheme(jar.get(THEME_COOKIE)?.value);
  return (
    <html lang={lang} data-theme={theme}>
      <body className="antialiased"><PrefsProvider lang={lang} theme={theme}>{children}<Toaster /></PrefsProvider></body>
    </html>
  );
}
