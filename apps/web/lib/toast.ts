import { create } from "zustand";
import { errorText } from "./api";

export interface Toast { id: number; kind: "ok" | "error"; text: string; ms: number }

/** Newest first. Old ones drop off, so a burst of actions never covers the page. */
const MAX = 3;
let nextId = 1;

export const useToasts = create<{ items: Toast[] }>(() => ({ items: [] }));

function push(kind: Toast["kind"], text: string, ms: number) {
  // The same text again replaces the old one, which restarts its countdown.
  useToasts.setState((s) => ({ items: [{ id: nextId++, kind, text, ms }, ...s.items.filter((t) => t.text !== text || t.kind !== kind)].slice(0, MAX) }));
}

/** Short response message at the top centre. Errors stay longer because they take longer to read. */
export const toast = {
  ok: (text: string) => push("ok", text, 4000),
  error: (e: unknown) => push("error", typeof e === "string" ? e : errorText(e), 9000),
  dismiss: (id: number) => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })),
};
