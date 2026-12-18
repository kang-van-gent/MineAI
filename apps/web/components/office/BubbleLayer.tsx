"use client";
import { useLayoutEffect, useRef } from "react";
import { usePop } from "@/lib/motion";
import type { Behavior } from "@/lib/office-behavior";
import { BehaviorIcon, BlockedIcon } from "./icons";
import { bubbleElements, useOverlay, type BubbleState } from "./overlay";
import { useT } from "@/lib/prefs";

const TONE: Record<Behavior["tone"], string> = {
  ok: "bg-paper", busy: "bg-glow", warn: "bg-warn", bad: "bg-coral text-white", muted: "bg-ink/20",
};

/** The status bubble over a character. It pops (GSAP) whenever the real state changes. */
function Bubble({ b }: { b: BubbleState }) {
  const tr = useT();
  const root = useRef<HTMLDivElement>(null);
  const pop = usePop<HTMLDivElement>(`${b.behavior.anim}:${b.blocked}`);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    bubbleElements.set(b.agentId, el);
    return () => { if (bubbleElements.get(b.agentId) === el) bubbleElements.delete(b.agentId); };
  }, [b.agentId]);
  const visible = !!b.behavior.icon || b.showLabel || b.missingSeat || b.blocked;
  return (
    <div ref={root} className="absolute top-0 left-0 flex flex-col items-center gap-0.5 whitespace-nowrap select-none" style={{ visibility: "hidden", opacity: b.dimmed ? 0.55 : 1 }}
      data-agent={b.name} data-anim={b.behavior.anim} data-walking={b.walkingTo ?? ""} data-blocked={b.blocked || undefined}>
      {visible && (
        <div ref={pop} className={`flex items-center gap-1 rounded-full border-2 border-line px-1.5 text-[11px] font-black leading-4 shadow-[1px_1px_0_var(--color-shadow)] ${TONE[b.behavior.tone]}`} title={b.behavior.state}>
          <BehaviorIcon icon={b.behavior.icon} />
          {b.showLabel && <span>{tr.any(b.behavior.label)}</span>}
          {b.missingSeat && <span>· {tr("seat missing")}</span>}
          {b.blocked && <span className="flex items-center gap-0.5"><BlockedIcon className="size-3" aria-hidden /> {tr("can't reach")}</span>}
        </div>
      )}
      {b.showLabel && <div className="rounded bg-ink px-1.5 text-[10px] font-bold text-paper">{b.name} · {tr.any(b.role)} · {tr.code(b.behavior.state)}</div>}
    </div>
  );
}

/** One DOM layer for every character bubble, positioned by the scene each frame. */
export function BubbleLayer() {
  const bubbles = useOverlay((s) => s.bubbles);
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden" aria-hidden>
      {Object.values(bubbles).map((b) => <Bubble key={b.agentId} b={b} />)}
    </div>
  );
}
