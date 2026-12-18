import type { Lang } from "./i18n";

/** Display preferences, kept in cookies so the server renders the right language and theme first time. */
export type Theme = "system" | "light" | "dark";
export const LANG_COOKIE = "aicos_lang";
export const THEME_COOKIE = "aicos_theme";
/** "collapsed" shows the side menu as icons only. */
export const NAV_COOKIE = "aicos_nav";
export const rememberPref = (name: string, value: string) => { document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`; };

/** Saved choice first; otherwise the browser's most preferred language, when it is one we have. */
export function pickLang(cookie: string | undefined, acceptLanguage: string | null | undefined): Lang {
  if (cookie === "th" || cookie === "en") return cookie;
  const ranked = (acceptLanguage ?? "").split(",").map((part, i) => {
    const [tag = "", ...params] = part.trim().toLowerCase().split(";");
    const q = Number(params.find((p) => p.trim().startsWith("q="))?.trim().slice(2) ?? 1);
    return { lang: tag.split("-")[0], q: Number.isFinite(q) ? q : 0, i };
  }).filter((x) => x.q > 0).sort((a, b) => b.q - a.q || a.i - b.i);
  const hit = ranked.find((x) => x.lang === "th" || x.lang === "en");
  return hit?.lang === "th" ? "th" : "en";
}

export const pickTheme = (cookie: string | undefined): Theme => (cookie === "light" || cookie === "dark" ? cookie : "system");
