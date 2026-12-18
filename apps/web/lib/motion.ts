"use client";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useRef, type DependencyList, type RefObject } from "react";

gsap.registerPlugin(useGSAP);
gsap.defaults({ ease: "power2.out", duration: 0.35 });

/** OS-level reduced motion, plus the in-app toggle (set on <html data-reduced-motion>). */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.reducedMotion === "true";
}

export function setReducedMotionFlag(on: boolean) {
  if (typeof document !== "undefined") document.documentElement.dataset.reducedMotion = on ? "true" : "false";
}

/**
 * Entrance animation for a component's root. Runs on mount and whenever `deps` change; reverted on
 * unmount by useGSAP. With reduced motion the element is simply shown.
 */
export function useEnter<T extends HTMLElement>(from: gsap.TweenVars, deps: DependencyList = [], opts: { stagger?: string; delay?: number } = {}): RefObject<T | null> {
  const ref = useRef<T>(null);
  useGSAP(() => {
    const el = ref.current;
    if (!el) return;
    const targets = opts.stagger ? el.querySelectorAll(opts.stagger) : el;
    if (prefersReducedMotion()) {
      gsap.set(targets, { clearProps: "all" });
      return;
    }
    gsap.from(targets, { autoAlpha: 0, ...from, delay: opts.delay ?? 0, stagger: opts.stagger ? 0.04 : 0, clearProps: "transform,opacity,visibility" });
  }, { scope: ref, dependencies: [...deps], revertOnUpdate: true });
  return ref;
}

/** Small "pop" when a value changes (status bubbles, counters). */
export function usePop<T extends HTMLElement>(key: unknown): RefObject<T | null> {
  const ref = useRef<T>(null);
  const first = useRef(true);
  useGSAP(() => {
    if (first.current) { first.current = false; return; }
    if (!ref.current || prefersReducedMotion()) return;
    gsap.fromTo(ref.current, { scale: 0.6 }, { scale: 1, duration: 0.45, ease: "back.out(2.5)", clearProps: "transform" });
  }, { dependencies: [key], scope: ref });
  return ref;
}

export { gsap, useGSAP };
