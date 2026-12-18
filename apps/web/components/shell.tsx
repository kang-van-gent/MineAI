"use client";
import {
  Bot, Box, Building, Cpu, Inbox, LayoutDashboard, LogOut, Network, Palette, PanelLeftClose, PanelLeftOpen, Settings, SquareKanban, Users, Wallet, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, money } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import type { Msg } from "@/lib/i18n";
import { useLive } from "@/lib/live";
import { useEnter } from "@/lib/motion";
import { NAV_COOKIE, rememberPref } from "@/lib/prefs-shared";
import { useMembership, useSession } from "@/lib/session";
import { Preferences } from "./preferences";
import { Badge, DemoBadge } from "./ui";
import { useT } from "@/lib/prefs";

type NavItem = { href: string; label: Msg; icon: LucideIcon };
const NAV: { title: Msg; items: NavItem[] }[] = [
  { title: "Workspace", items: [
    { href: "/", label: "Live Office", icon: Building },
    { href: "/overview", label: "Overview", icon: LayoutDashboard },
  ] },
  { title: "Team", items: [
    { href: "/employees", label: "Employees", icon: Users },
    { href: "/organization", label: "Organization", icon: Network },
  ] },
  { title: "Work", items: [
    { href: "/operations", label: "Operations", icon: SquareKanban },
    { href: "/inbox", label: "Human Inbox", icon: Inbox },
    { href: "/finance", label: "Finance", icon: Wallet },
  ] },
  { title: "Studio", items: [
    { href: "/characters", label: "Character Studio", icon: Palette },
    { href: "/assets", label: "Asset Studio", icon: Box },
  ] },
  { title: "System", items: [
    { href: "/infrastructure", label: "AI Infrastructure", icon: Cpu },
    { href: "/settings", label: "Settings", icon: Settings },
  ] },
];

/** Fades each page in on navigation (GSAP; skipped with reduced motion). */
function PageFade({ children, path }: { children: ReactNode; path: string }) {
  const ref = useEnter<HTMLDivElement>({ y: 10, duration: 0.35 }, [path]);
  return <div ref={ref} className="flex min-h-0 flex-1 flex-col">{children}</div>;
}

function ConnIndicator() {
  const tr = useT();
  const { conn, lastSyncedAt, lastSeq } = useLive();
  const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((x) => x + 1), 5000); return () => clearInterval(t); }, []);
  const ago = lastSyncedAt ? Math.round((Date.now() - lastSyncedAt) / 1000) : null;
  return (
    <div className="flex items-center gap-2 text-xs" aria-live="polite">
      <Badge value={conn === "connecting" ? "reconnecting" : conn} />
      <span className="opacity-70">{ago === null ? tr("not synced") : tr("synced {n}s ago", { n: ago })} · {tr("seq")} {lastSeq}</span>
      {conn !== "live" && <span className="font-bold text-alert">{tr("data may be stale")}</span>}
    </div>
  );
}

function KpiBar() {
  const tr = useT();
  const { data } = useCompanyData<any>("/overview");
  const [open, setOpen] = useState(true);
  if (!data) return null;
  const running = data.agents.byExecution.RUNNING ?? 0;
  const b = data.budget[0];
  return (
    <div className="card mb-4 px-4 py-2">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
        <button className="text-xs underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? tr("hide KPIs") : tr("show KPIs")}</button>
        {open && (
          <>
            <span>{tr("Control")} <Badge value={data.company.controlState} /></span>
            <span>{tr("Settled revenue")} <b>{money(data.revenue.settledMinor)}</b></span>
            <span>{tr("Budget")} {b ? <b>{money(b.committedMinor)} / {money(b.capMinor)} ({b.percent}%)</b> : <b className="text-alert">{tr("no approved budget")}</b>}</span>
            {data.unresolvedCost.count > 0 && <span title={tr("Attempts whose actual cost is unknown; maximum stays held")}>{tr("Unresolved cost")} <b>{data.unresolvedCost.count}</b></span>}
            <span>{tr("Running agents")} <b>{running}</b></span>
            <Link href="/inbox" className="underline">{tr("Human tasks")} <b>{data.humanTasksOpen}</b></Link>
            <span>{tr("Quota")} {data.runtimes.map((r: any) => <Badge key={r.id} value={r.quotaResetAt && new Date(r.quotaResetAt) > new Date() ? "WAITING_QUOTA" : r.capabilityStatus} title={tr.any(r.name)} />)}</span>
            <span>{tr("Workers")} <b className={data.workers.length ? "" : "text-alert"}>{data.workers.length}</b></span>
          </>
        )}
      </div>
    </div>
  );
}

/** Side menu in sections. Collapsed, it keeps only the icons (names stay as tooltips and for screen readers). */
function SideNav({ initialCollapsed, pathname }: { initialCollapsed: boolean; pathname: string }) {
  const tr = useT();
  const router = useRouter();
  const { memberships, companyId, selectCompany, email } = useSession();
  const membership = useMembership();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = () => { rememberPref(NAV_COOKIE, collapsed ? "open" : "collapsed"); setCollapsed(!collapsed); };
  const signOut = async () => { await api("/v1/auth/logout", { method: "POST" }).catch(() => {}); useLive.getState().disconnect(); router.replace("/login"); };
  const toggleLabel = collapsed ? tr("Expand menu") : tr("Collapse menu");

  return (
    <nav aria-label={tr("Main")} data-collapsed={collapsed || undefined}
      className={`sticky top-0 flex h-screen shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r-2 border-line bg-cream py-4 transition-[width] duration-200 ${collapsed ? "w-16 px-2.5" : "w-56 px-4"}`}>
      <div className={`mb-4 flex gap-2 ${collapsed ? "flex-col items-center" : "items-start justify-between"}`}>
        {collapsed ? <Bot className="size-6" aria-hidden /> : (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-base font-black leading-tight whitespace-nowrap"><Bot className="size-5 shrink-0" aria-hidden />{tr("AI Company OS")}</div>
            <div className="text-xs opacity-70">{tr("Milestone B · live office + builder")}</div>
          </div>
        )}
        <button type="button" className="grid size-8 shrink-0 place-items-center rounded-lg hover:bg-paper/60" onClick={toggle} aria-expanded={!collapsed} aria-label={toggleLabel} title={toggleLabel}>
          {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
        </button>
      </div>
      {!collapsed && (
        <select className="input mb-4" value={companyId ?? ""} onChange={(e) => selectCompany(e.target.value)} aria-label={tr("Company")}>
          {memberships.map((m) => <option key={m.companyId} value={m.companyId}>{m.companyName}{m.isDemo ? ` (${tr("DEMO")})` : ""}</option>)}
        </select>
      )}
      <div className={collapsed ? "space-y-2" : "space-y-2.5"}>
        {NAV.map((s, i) => (
          <section key={s.title} aria-label={tr(s.title)} className={collapsed && i ? "border-t-2 border-ink/15 pt-2" : ""}>
            {!collapsed && <h2 className="label mb-0.5 px-2 whitespace-nowrap">{tr(s.title)}</h2>}
            <ul className="space-y-0.5">
              {s.items.map((n) => {
                const on = pathname === n.href || (n.href !== "/" && pathname.startsWith(n.href));
                return (
                  <li key={n.href}>
                    <Link href={n.href} aria-current={on ? "page" : undefined} aria-label={collapsed ? tr(n.label) : undefined} title={collapsed ? tr(n.label) : undefined}
                      className={`flex items-center gap-2 rounded-lg border-2 text-sm font-semibold whitespace-nowrap ${collapsed ? "justify-center py-2" : "px-2 py-1"} ${on ? "border-line bg-paper" : "border-transparent hover:bg-paper/60"}`}>
                      <n.icon className="size-4 shrink-0" aria-hidden />{!collapsed && tr(n.label)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <div className="mt-auto pt-4">
        {!collapsed && (
          <div className="mb-3 rounded-lg border-2 border-dashed border-ink/40 p-2 text-xs opacity-80">
            {tr("The office is a view of real business state. The engine runs headless and never depends on it.")}
          </div>
        )}
        <Preferences compact={collapsed} />
        {collapsed ? (
          <button type="button" className="mx-auto mt-3 grid size-8 place-items-center rounded-lg hover:bg-paper/60" onClick={signOut} aria-label={tr("Sign out")} title={`${tr("Sign out")} (${email})`}><LogOut className="size-4" aria-hidden /></button>
        ) : (
          <div className="mt-3 text-xs">
            <div className="truncate opacity-70">{email}</div>
            <div className="opacity-70">{tr("role:")} {membership ? tr.code(membership.role) : ""}</div>
            <button type="button" className="mt-1 flex items-center gap-1 underline" onClick={signOut}><LogOut className="size-3.5" aria-hidden /> {tr("Sign out")}</button>
          </div>
        )}
      </div>
    </nav>
  );
}

export function Shell({ children, navCollapsed }: { children: ReactNode; navCollapsed: boolean }) {
  const tr = useT();
  const { status, load, companyId } = useSession();
  const membership = useMembership();
  const connect = useLive((s) => s.connect);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (status === "anonymous") router.replace("/login"); }, [status, router]);
  useEffect(() => { if (companyId) connect(companyId); }, [companyId, connect]);

  if (status !== "ready" || !companyId) return <div className="p-8 text-sm opacity-70">{tr("Loading…")}</div>;
  return (
    <div className="flex min-h-screen">
      <SideNav initialCollapsed={navCollapsed} pathname={pathname} />
      <main className="flex min-w-0 flex-1 flex-col p-6">
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black">{membership?.companyName}</h1>
            {membership?.isDemo && <DemoBadge />}
          </div>
          <ConnIndicator />
        </header>
        <StopBanner />
        <KpiBar />
        <PageFade path={pathname}>{children}</PageFade>
      </main>
    </div>
  );
}

function StopBanner() {
  const tr = useT();
  const { data } = useCompanyData<any>("/overview");
  if (!data || data.company.controlState === "RUNNING") return null;
  return (
    <div role="alert" className="card mb-4 border-coral bg-coral/15 p-3 text-sm">
      <b>{tr("Emergency stop:")} {tr.code(data.company.controlState)}.</b> {data.company.controlState === "STOPPING" ? tr("Waiting for running attempts to cancel; no new work is dispatched.") : tr("No work is dispatched until the owner resumes.")} {tr("Reason:")} {data.company.controlReason ?? "—"} · <Link className="underline" href="/settings">{tr("Resume in Settings")}</Link>
    </div>
  );
}
