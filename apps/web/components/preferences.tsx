"use client";
import { Languages, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { LANGS, type Msg } from "@/lib/i18n";
import { usePrefs, useT } from "@/lib/prefs";
import type { Theme } from "@/lib/prefs-shared";

const THEMES: { id: Theme; label: Msg; icon: LucideIcon }[] = [
  { id: "system", label: "Same as device", icon: Monitor },
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
];

/** Language and theme switch (sidebar and sign-in page). Choices are remembered on this browser. */
export function Preferences({ className = "", compact }: { className?: string; compact?: boolean }) {
  const tr = useT();
  const { lang, setLang, theme, setTheme } = usePrefs();
  if (compact) {
    // Icon-only menu: one button each, stepping through the choices.
    const other = LANGS.find((l) => l.id !== lang)!;
    const i = THEMES.findIndex((t) => t.id === theme);
    const now = THEMES[i]!, next = THEMES[(i + 1) % THEMES.length]!;
    const themeLabel = `${tr("Theme")}: ${tr(now.label)} → ${tr(next.label)}`;
    return (
      <div className={`flex flex-col items-center gap-2 ${className}`}>
        <button type="button" lang={other.id} className="btn btn-icon" aria-label={other.label} title={other.label} onClick={() => setLang(other.id)}><Languages className="size-4" aria-hidden /></button>
        <button type="button" className="btn btn-icon" aria-label={themeLabel} title={themeLabel} onClick={() => setTheme(next.id)}><now.icon className="size-4" aria-hidden /></button>
      </div>
    );
  }
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <div className="flex items-center gap-1" role="group" aria-label={tr("Language")}>
        <Languages className="size-4 opacity-70" aria-hidden />
        {LANGS.map((l) => (
          <button key={l.id} type="button" lang={l.id} className="btn btn-small" aria-pressed={lang === l.id} onClick={() => setLang(l.id)}>{l.label}</button>
        ))}
      </div>
      <div className="flex items-center gap-1" role="group" aria-label={tr("Theme")}>
        {THEMES.map((t) => (
          <button key={t.id} type="button" className="btn btn-small" aria-pressed={theme === t.id} aria-label={tr(t.label)} title={tr(t.label)} onClick={() => setTheme(t.id)}><t.icon className="size-4" /></button>
        ))}
      </div>
    </div>
  );
}
