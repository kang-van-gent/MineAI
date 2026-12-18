"use client";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { setCurrentLang, translator, type Lang, type Tr } from "./i18n";
import { LANG_COOKIE, rememberPref as remember, THEME_COOKIE, type Theme } from "./prefs-shared";

interface Prefs {
  lang: Lang;
  theme: Theme;
  setLang: (lang: Lang) => void;
  setTheme: (theme: Theme) => void;
}

const Ctx = createContext<Prefs | null>(null);

export function PrefsProvider({ lang: initialLang, theme: initialTheme, children }: { lang: Lang; theme: Theme; children: ReactNode }) {
  const [lang, setLangState] = useState(initialLang);
  const [theme, setThemeState] = useState(initialTheme);
  // Set while rendering, so everything below already formats dates and errors in this language.
  if (typeof window !== "undefined") setCurrentLang(lang);

  const setLang = useCallback((next: Lang) => {
    remember(LANG_COOKIE, next);
    document.documentElement.lang = next;
    setLangState(next);
  }, []);
  const setTheme = useCallback((next: Theme) => {
    remember(THEME_COOKIE, next);
    document.documentElement.dataset.theme = next;
    setThemeState(next);
  }, []);
  const value = useMemo(() => ({ lang, theme, setLang, setTheme }), [lang, theme, setLang, setTheme]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs(): Prefs {
  const p = useContext(Ctx);
  if (!p) throw new Error("PrefsProvider is missing");
  return p;
}

/** The translate function for this component; the component re-renders when the language changes. */
export const useT = (): Tr => translator(usePrefs().lang);
