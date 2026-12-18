"use client";
import { useState, type ReactNode } from "react";
import { errorText } from "@/lib/api";
import { useT } from "@/lib/prefs";
import { toast } from "@/lib/toast";

const STATE_COLORS: Record<string, string> = {
  SUCCEEDED: "bg-teal text-white", ACTIVE: "bg-teal text-white", RUNNING: "bg-glow", AVAILABLE: "bg-teal text-white", APPROVED: "bg-teal text-white", COMPLETED: "bg-teal text-white", SETTLED: "bg-teal text-white", live: "bg-teal text-white",
  FAILED: "bg-coral text-white", ERROR: "bg-coral text-white", CANCELLED: "bg-ink/20", REJECTED: "bg-coral text-white", UNAVAILABLE: "bg-coral text-white", STOPPED: "bg-coral text-white", ARCHIVED: "bg-ink/20", EXPIRED: "bg-ink/20", offline: "bg-coral text-white",
  WAITING_HUMAN: "bg-cream", WAITING_APPROVAL: "bg-cream", WAITING_QUOTA: "bg-cream", WAITING_RUNTIME: "bg-cream", OPEN: "bg-cream", UNRESOLVED: "bg-cream", STOPPING: "bg-glow", CANCEL_REQUESTED: "bg-glow", reconnecting: "bg-glow",
};

/** A status value. Shown in the chosen language; the raw code stays available as the tooltip. `text` marks a plain name. */
export function Badge({ value, title, text }: { value: string; title?: string; text?: boolean }) {
  const tr = useT();
  const shown = text ? value : tr.code(value);
  return <span title={title ?? (shown !== value ? value : undefined)} className={`inline-block rounded-md border-2 border-line px-1.5 py-0 text-[11px] font-bold tracking-wide whitespace-nowrap ${STATE_COLORS[value] ?? "bg-paper"}`}>{shown}</span>;
}

export function DemoBadge() {
  const tr = useT();
  return <span className="rounded-md border-2 border-line bg-coral px-2 text-xs font-black tracking-widest text-white" title={tr("Mock data and mock runtime. Nothing here is real revenue or real cost.")}>{tr("DEMO")}</span>;
}

export function Section({ title, actions, children, className = "" }: { title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-black">{title}</h2>
        <div className="flex gap-2">{actions}</div>
      </div>
      {children}
    </section>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return <div role="alert" className="my-2 rounded-lg border-2 border-coral bg-coral/10 p-2 text-sm">{errorText(error)}</div>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="label block">{label}</span>
      {children}
      {hint && <span className="block text-xs opacity-60">{hint}</span>}
    </label>
  );
}

/**
 * Runs an async action with pending + error state and answers with a toast: `done` on success, the
 * reason on failure. Returns undefined when it failed. `quiet` leaves the error to the caller.
 */
export function useAction(opts: { quiet?: boolean } = {}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async <T,>(fn: () => Promise<T>, done?: string): Promise<{ value: T } | undefined> => {
    setPending(true);
    setError(null);
    try {
      const value = await fn();
      if (done) toast.ok(done);
      return { value };
    } catch (e) {
      setError(e);
      if (!opts.quiet) toast.error(e);
      return undefined;
    } finally {
      setPending(false);
    }
  };
  return { pending, error, run };
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-4 text-center text-sm opacity-60">{children}</p>;
}

export function Json({ value }: { value: unknown }) {
  return <pre className="max-h-72 overflow-auto rounded-lg border-2 border-ink/30 bg-field p-2 text-xs">{JSON.stringify(value, null, 2)}</pre>;
}
