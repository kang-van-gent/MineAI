import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export const clampWidth = (w: number, min: number, max: number) => Math.round(Math.max(min, Math.min(Math.max(min, max), w)));

const KEY = "aicos_width_";
function savedWidth(name: string): number | null {
  try {
    const n = Number(localStorage.getItem(KEY + name));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null; // storage blocked: the panel still works, it just is not remembered
  }
}

/**
 * Width of a panel on the right edge, changed by dragging its left edge (or with the arrow keys) and
 * remembered on this browser. `max` is read when needed, so it follows the window size.
 */
export function useRightPanelWidth(name: string, initial: number, min: number, max: () => number) {
  const [wanted, setWanted] = useState(() => savedWidth(name) ?? initial);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const limit = max();
  const width = clampWidth(wanted, min, limit);
  const latest = useRef(width);
  latest.current = width;

  const set = (w: number) => { latest.current = clampWidth(w, min, max()); setWanted(latest.current); };
  const save = () => { try { localStorage.setItem(KEY + name, String(latest.current)); } catch { /* not remembered */ } };
  const jump = (w: number) => { set(w); save(); };

  const handle = {
    role: "separator" as const,
    "aria-orientation": "vertical" as const,
    "aria-valuenow": width,
    "aria-valuemin": min,
    "aria-valuemax": Math.max(min, Math.round(limit)),
    tabIndex: 0,
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault(); // no text selection while dragging
      e.currentTarget.focus({ preventScroll: true });
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, width: latest.current };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => { if (drag.current) set(drag.current.width + drag.current.x - e.clientX); },
    onLostPointerCapture: () => { if (drag.current) { drag.current = null; save(); } },
    onDoubleClick: () => jump(latest.current >= max() - 1 ? initial : max()),
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const to = { ArrowLeft: latest.current + 40, ArrowRight: latest.current - 40, Home: min, End: max() }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      jump(to);
    },
  };
  return { width, handle };
}
