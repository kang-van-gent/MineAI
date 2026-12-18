"use client";
import { Check, CircleAlert, X } from "lucide-react";
import { useRef } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "@/lib/motion";
import { useT } from "@/lib/prefs";
import { toast, useToasts, type Toast } from "@/lib/toast";

const R = 14;
const LENGTH = 2 * Math.PI * R;

/** The time left is the ring around the icon. Pointing at or focusing the toast pauses it. */
function ToastItem({ t }: { t: Toast }) {
  const tr = useT();
  const root = useRef<HTMLDivElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const countdown = useRef<gsap.core.Tween | null>(null);
  useGSAP(() => {
    const still = prefersReducedMotion();
    if (!still) gsap.from(root.current, { y: -16, autoAlpha: 0, duration: 0.25 });
    countdown.current = gsap.fromTo(ring.current, { strokeDashoffset: 0 }, {
      strokeDashoffset: LENGTH, duration: t.ms / 1000, ease: still ? "steps(4)" : "none", onComplete: () => toast.dismiss(t.id),
    });
  }, { scope: root });
  const pause = () => countdown.current?.pause();
  const resume = () => countdown.current?.resume();
  const Icon = t.kind === "ok" ? Check : CircleAlert;
  const tone = t.kind === "ok" ? "text-focus" : "text-alert";
  return (
    <div ref={root} role={t.kind === "ok" ? "status" : "alert"} data-toast={t.kind} onPointerEnter={pause} onPointerLeave={resume} onFocus={pause} onBlur={resume}
      className="pointer-events-auto flex max-w-full items-center gap-2.5 rounded-3xl border border-ink/15 bg-paper py-1.5 pr-2 pl-1.5 text-sm shadow-lg">
      <span className={`relative grid size-8 shrink-0 place-items-center ${tone}`}>
        <svg viewBox="0 0 32 32" className="absolute inset-0 -rotate-90" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="16" cy="16" r={R} opacity="0.2" />
          <circle ref={ring} cx="16" cy="16" r={R} strokeDasharray={LENGTH} data-toast-ring />
        </svg>
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 break-words">{t.text}</span>
      <button type="button" className="grid size-6 shrink-0 place-items-center rounded-full opacity-60 hover:opacity-100" onClick={() => toast.dismiss(t.id)} aria-label={tr("Dismiss")}><X className="size-3.5" aria-hidden /></button>
    </div>
  );
}

export function Toaster() {
  const items = useToasts((s) => s.items);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[80] mx-auto flex w-fit max-w-[min(34rem,calc(100vw-1.5rem))] flex-col items-center gap-2">
      {items.map((t) => <ToastItem key={t.id} t={t} />)}
    </div>
  );
}
