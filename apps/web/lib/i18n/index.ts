/**
 * UI translation. English source text is the key, so `tr("Save version")` stays readable and a
 * message without a Thai entry is a type error (Msg is the key set of the Thai dictionary).
 *
 * - `tr("…", { n })`  UI copy, with `{n}` placeholders.
 * - `tr.any(text)`    text that arrives as data (server messages, built-in names). Known text is
 *                     translated, anything else (owner- or agent-written) is shown as it is.
 * - `tr.code(value)`  status and enum values. English shows the raw code.
 */
import { TH } from "./th";
import { TH_CODES, TH_DATA, TH_ERRORS, TH_PATTERNS } from "./th-data";

export type Lang = "en" | "th";
export const LANGS: { id: Lang; label: string }[] = [{ id: "th", label: "ไทย" }, { id: "en", label: "English" }];
export type Msg = keyof typeof TH;
export type Params = Record<string, string | number>;

export interface Tr {
  (msg: Msg, params?: Params): string;
  any: (text: string | null | undefined) => string;
  code: (value: string) => string;
  /** Plain-language text for an API error code; null in English (the code itself is shown). */
  error: (code: string | undefined) => string | null;
  lang: Lang;
}

const own = (o: Record<string, string>, k: string): string | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

export function fill(text: string, params?: Params): string {
  return params ? text.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(params, k) ? String(params[k]) : m)) : text;
}

function thaiData(text: string): string {
  const exact = own(TH_DATA, text);
  if (exact !== undefined) return exact;
  for (const [re, out] of TH_PATTERNS) {
    const m = re.exec(text);
    if (m) return out(...m.slice(1).map((x) => x ?? ""));
  }
  return text;
}

function build(lang: Lang): Tr {
  const th = lang === "th";
  return Object.assign((msg: Msg, params?: Params) => fill(th ? TH[msg] : msg, params), {
    any: (text: string | null | undefined) => (!text ? "" : th ? thaiData(text) : text),
    code: (value: string) => (th ? own(TH_CODES, value) ?? value : value),
    error: (code: string | undefined) => (th && code ? own(TH_ERRORS, code) ?? null : null),
    lang,
  });
}

const TRANSLATORS: Record<Lang, Tr> = { en: build("en"), th: build("th") };
export const translator = (lang: Lang): Tr => TRANSLATORS[lang];

/**
 * Language for code outside React (error text, dates, event descriptions, zustand stores). The
 * provider sets it in the browser only; a server process handles many users, so it stays English there.
 */
let current: Lang = "en";
export const setCurrentLang = (lang: Lang) => { current = lang; };
export const getT = (): Tr => TRANSLATORS[current];
