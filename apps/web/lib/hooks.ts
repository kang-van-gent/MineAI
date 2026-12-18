"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, co } from "./api";
import { useLive } from "./live";
import { useSession } from "./session";

/** Fetches a company-scoped read model; refetches (debounced) whenever live events arrive. */
export function useCompanyData<T = any>(path: string | null, opts: { live?: boolean } = { live: true }) {
  const companyId = useSession((s) => s.companyId);
  const tick = useLive((s) => s.tick);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!companyId || !path) return;
    try {
      setData(await api<T>(co(companyId, path)));
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [companyId, path]);

  useEffect(() => { setLoading(true); void load(); }, [load]);
  useEffect(() => {
    if (opts.live === false || tick === 0) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void load(), 300);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [tick, load, opts.live]);

  return { data, error, loading, reload: load };
}
