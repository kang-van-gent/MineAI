"use client";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { errorText } from "@/lib/api";
import { gsap, prefersReducedMotion, useGSAP } from "@/lib/motion";
import { useT } from "@/lib/prefs";
import { useRightPanelWidth } from "@/lib/resize";

/** The draggable left edge of a right-hand panel. The parent must be positioned. */
export function ResizeHandle({ handle }: { handle: ReturnType<typeof useRightPanelWidth>["handle"] }) {
  const tr = useT();
  return (
    <div {...handle} aria-label={tr("Resize panel")} title={tr("Drag to resize. Double-click for full width.")} data-resize-handle
      className="group absolute inset-y-0 left-0 z-10 hidden w-3 cursor-ew-resize touch-none items-center justify-center !outline-none sm:flex">
      <span className="h-12 w-1 rounded-full bg-ink/25 transition-[height,background-color] group-hover:bg-focus group-focus-visible:h-24 group-focus-visible:bg-focus group-active:bg-focus" aria-hidden />
    </div>
  );
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="file"]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]';

export interface DrawerSubmit {
  label: string;
  onSubmit: () => unknown;
  pending?: boolean;
  disabled?: boolean;
  danger?: boolean;
}

/**
 * The one place where things are created, edited or confirmed: a modal on the right that can be
 * dragged wider. With `submit` the content is a form with Save and Cancel at the bottom. Closing by
 * Escape, Cancel, ✕ or the backdrop asks first when something was typed (or `dirty` is set).
 */
export function Drawer({ title, name, intro, submit, error, dirty, onClose, children }: {
  title: string;
  /** Accessible name, when it should differ from the visible title. */
  name?: string;
  intro?: ReactNode;
  submit?: DrawerSubmit;
  error?: unknown;
  dirty?: boolean;
  onClose: () => void;
  children?: ReactNode;
}) {
  const tr = useT();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const typed = useRef(false);
  const [asking, setAsking] = useState(false);
  const { width, handle } = useRightPanelWidth("drawer", 480, 360, () => window.innerWidth - 24);
  const pending = !!submit?.pending;

  const requestClose = () => {
    if (pending) return;
    if (asking) return setAsking(false); // only "Discard changes" throws work away
    if (typed.current || dirty) return setAsking(true);
    onClose();
  };
  const close = useRef(requestClose);
  close.current = requestClose;

  useGSAP(() => {
    if (prefersReducedMotion()) return;
    gsap.from(panel.current, { xPercent: 100, duration: 0.3, ease: "power3.out", clearProps: "transform" });
    gsap.from("[data-backdrop]", { opacity: 0, duration: 0.25, clearProps: "opacity" });
  }, { scope: root });

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const html = document.documentElement;
    const before = { overflow: html.style.overflow, pad: html.style.paddingRight };
    html.style.paddingRight = `${window.innerWidth - html.clientWidth}px`;
    html.style.overflow = "hidden";
    const first = panel.current?.querySelector<HTMLElement>("[data-drawer-body] :is(input:not([type=file]), select, textarea, [data-dropzone])");
    (first ?? panel.current)?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); close.current(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const all = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      const at = document.activeElement;
      const edge = e.shiftKey ? all[0] : all[all.length - 1];
      if (at === edge || at === panel.current || !panel.current.contains(at)) {
        e.preventDefault();
        (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      html.style.overflow = before.overflow;
      html.style.paddingRight = before.pad;
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  const body = (
    <>
      <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4" data-drawer-body>
        <div className="@container space-y-3">
          {intro && <p className="text-xs opacity-75">{intro}</p>}
          {children}
        </div>
      </div>
      {(submit || asking) && (
        <footer className="space-y-2 border-t-2 border-line px-5 py-3">
          {/* Also announced by the toast, so it is not a second alert. */}
          {!!error && <div className="rounded-lg border-2 border-coral bg-coral/10 p-2 text-sm break-words" data-drawer-error>{errorText(error)}</div>}
          {/* Separate keys: a reused button would turn into the submit button during the click and save the form. */}
          {asking ? (
            <div key="ask" className="flex flex-wrap items-center justify-end gap-2" role="alert">
              <span className="mr-auto text-sm font-semibold">{tr("Close without saving?")}</span>
              <button type="button" className="btn" autoFocus onClick={() => setAsking(false)}>{tr("Keep editing")}</button>
              <button type="button" className="btn btn-danger" onClick={onClose}>{tr("Discard changes")}</button>
            </div>
          ) : submit && (
            <div key="actions" className="flex justify-end gap-2">
              <button type="button" className="btn" disabled={pending} onClick={requestClose}>{tr("Cancel")}</button>
              <button type="submit" className={`btn ${submit.danger ? "btn-danger" : "btn-primary"}`} disabled={pending || submit.disabled}>{pending ? tr("Working…") : submit.label}</button>
            </div>
          )}
        </footer>
      )}
    </>
  );

  return createPortal(
    <div ref={root} className="fixed inset-0 z-50 overflow-hidden">
      <div data-backdrop className="absolute inset-0 bg-black/45" onClick={requestClose} />
      <aside ref={panel} role="dialog" aria-modal="true" aria-label={name ?? title} tabIndex={-1} style={{ width }} onInput={() => { typed.current = true; }}
        className="absolute inset-y-0 right-0 flex !max-w-full flex-col border-l-2 border-line bg-paper !outline-none max-sm:!w-full">
        <ResizeHandle handle={handle} />
        <header className="flex items-center justify-between gap-3 border-b-2 border-line px-5 py-3">
          <h2 className="min-w-0 text-lg font-black break-words">{title}</h2>
          <button type="button" className="btn btn-icon" onClick={requestClose} disabled={pending} aria-label={tr("Close")}><X className="size-4" aria-hidden /></button>
        </header>
        {submit ? (
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!pending && !submit.disabled && !asking) void submit.onSubmit(); }}>{body}</form>
        ) : <div className="flex min-h-0 flex-1 flex-col">{body}</div>}
      </aside>
    </div>,
    document.body,
  );
}
