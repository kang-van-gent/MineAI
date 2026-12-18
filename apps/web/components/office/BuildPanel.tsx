"use client";
import type { AssetSpec, InteractionPoint } from "@aicos/contracts";
import {
  Box, Check, CircleAlert, CloudUpload, Copy, Grid3x3, Image as ImageIcon, LoaderCircle, LogOut, Redo2, RotateCcw, RotateCw,
  Search, Send, Shapes, Trash, Undo2, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, co, errorText, fileUrl, uploadFile, type UploadedFile } from "@/lib/api";
import { Drawer } from "@/components/drawer";
import { FileDropzone } from "@/components/dropzone";
import { Field, useAction } from "@/components/ui";
import { useCompanyData } from "@/lib/hooks";
import { useEnter } from "@/lib/motion";
import { useBuilder, type Snap } from "./builder";
import { deleteObject, draftProblems, duplicateObject, rotateObject, workstationsOn, type Versions } from "./builder-ops";
import { RENDERER_LABEL } from "./icons";
import { decodeImage, encodeTrimmed, trimAndPivot } from "./image-tools";
import type { OfficeAssetVersion, OfficeData } from "./store";
import { occupants } from "./walk";
import { useT } from "@/lib/prefs";

const RENDERER_ICON = { procedural: Box, sprite2d: ImageIcon, glb: Shapes, character2d: ImageIcon } as const;

interface CatalogAsset {
  id: string;
  key: string;
  name: string;
  kind: string;
  currentVersionId: string | null;
  versions: { id: string; version: number; spec: AssetSpec }[];
}

const toVersion = (a: CatalogAsset): OfficeAssetVersion | null => {
  const v = a.versions.find((x) => x.id === a.currentVersionId) ?? a.versions[0];
  return v ? { versionId: v.id, assetId: a.id, key: a.key, name: a.name, kind: a.kind, version: v.version, spec: v.spec } : null;
};

// ---------------------------------------------------------------- top bar

function BuildBar({ office, problems, onDone }: { office: OfficeData; problems: string[]; onDone: () => void }) {
  const tr = useT();
  const b = useBuilder();
  const ref = useEnter<HTMLDivElement>({ y: -24, duration: 0.4 });
  const [discarding, setDiscarding] = useState(false);
  const saveText = tr(({ idle: "No changes", pending: "Unsaved…", saving: "Saving…", saved: "Draft saved", error: "Not saved" } as const)[b.saveState]);
  // "idle" means there is no draft yet (nothing changed since opening).
  const canPublish = !b.busy && !b.stale && problems.length === 0 && b.saveState !== "error" && b.saveState !== "idle";

  return (
    <div ref={ref} className="absolute top-3 right-3 left-[288px] z-40 mx-auto flex w-fit flex-wrap items-center gap-1 rounded-xl bg-paper/95 p-1.5 shadow-[2px_2px_0_var(--color-shadow)]" role="toolbar" aria-label={tr("Build mode")}>
      <span className="flex items-center gap-1 px-1 text-xs font-black tracking-wide uppercase"><Grid3x3 className="size-4" aria-hidden /> {tr("Build")}</span>
      <button className="btn btn-icon" onClick={b.undo} disabled={!b.past.length} aria-label={tr("Undo")} title={tr("Undo (Ctrl+Z)")}><Undo2 className="size-4" /></button>
      <button className="btn btn-icon" onClick={b.redo} disabled={!b.future.length} aria-label={tr("Redo")} title={tr("Redo (Ctrl+Shift+Z)")}><Redo2 className="size-4" /></button>
      <label className="flex items-center gap-1 px-1 text-xs">{tr("Snap")}
        <select className="input !w-auto !py-0.5" value={b.snap} onChange={(e) => b.setSnap(Number(e.target.value) as Snap)} aria-label={tr("Snap")}>
          <option value={0}>{tr("off")}</option><option value={0.25}>0.25 m</option><option value={0.5}>0.5 m</option>
        </select>
      </label>
      <span className={`flex items-center gap-1 px-1 text-xs ${b.saveState === "error" ? "font-bold text-alert" : "opacity-75"}`} data-save-state={b.saveState} aria-live="polite">
        {b.saveState === "saving" || b.saveState === "pending" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : b.saveState === "saved" ? <Check className="size-3.5" aria-hidden /> : null}
        {saveText}
      </span>
      <button className="btn btn-primary" disabled={!canPublish} title={b.saveState === "idle" ? tr("Make a change first") : problems.length ? tr("Fix the problems first") : b.stale ? tr("Discard: the office changed since this draft started") : tr("Publish this layout")}
        onClick={async () => { if (await b.publish()) onDone(); }}>
        <Send className="size-4" aria-hidden /> {tr("Publish")}
      </button>
      <button className="btn" onClick={() => setDiscarding(true)} disabled={b.busy}><Trash className="size-4" aria-hidden /> {tr("Discard draft")}</button>
      {discarding && (
        <Drawer title={tr("Discard all draft changes?")} submit={{ label: tr("Discard"), danger: true, pending: b.busy, onSubmit: async () => { await b.discard(); setDiscarding(false); } }} onClose={() => setDiscarding(false)}>
          <p className="text-sm">{tr("You go back to the published office. This cannot be undone.")}</p>
        </Drawer>
      )}
      <button className="btn" onClick={() => { b.close(); onDone(); }} title={tr("Leave build mode; the draft stays saved")}><LogOut className="size-4" aria-hidden /> {tr("Exit")}</button>
      {b.stale && <div role="alert" className="w-full rounded-lg bg-coral/15 px-2 py-1 text-xs"><b>{tr("The office was published (rev {n}) after this draft started.", { n: b.publishedRevision })}</b> {tr("Discard the draft to rebuild it on the latest layout.")}</div>}
      {office.layout.revision !== b.publishedRevision && !b.stale && <span className="sr-only">{tr("published revision changed")}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- catalog + upload

function Catalog({ companyId, versions }: { companyId: string; versions: Record<string, OfficeAssetVersion> }) {
  const tr = useT();
  const b = useBuilder();
  const catalog = useCompanyData<CatalogAsset[]>("/assets", { live: false });
  const [q, setQ] = useState("");
  const [uploading, setUploading] = useState(false);
  const ref = useEnter<HTMLElement>({ x: -40, duration: 0.45 }, [], {});
  const addAssets = b.addAssets;
  const items = useMemo(() => (catalog.data ?? []).filter((a) => a.kind !== "CHARACTER").map(toVersion).filter((v): v is OfficeAssetVersion => !!v), [catalog.data]);
  useEffect(() => { if (items.length) addAssets(Object.fromEntries(items.map((v) => [v.versionId, v]))); }, [items, addAssets]);
  const shown = items.filter((v) => !q || `${v.name} ${tr.any(v.name)} ${v.key} ${v.kind} ${tr.code(v.kind)}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <aside ref={ref} className="card absolute top-3 bottom-3 left-3 z-40 flex w-[264px] flex-col p-3" aria-label={tr("Asset catalog")}>
      <div className="label mb-1">{tr("Add to the office")}</div>
      <label className="relative mb-2 block">
        <Search className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 opacity-60" aria-hidden />
        <input className="input !pl-8" placeholder={tr("Search assets")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tr("Search assets")} />
      </label>
      {b.placing && (
        <div className="mb-2 flex items-center justify-between rounded-lg bg-glow px-2 py-1 text-xs">
          <span>{tr("Click the floor to place")} <b>{tr.any(versions[b.placing]?.name)}</b>. {tr("Shift-click places more.")}</span>
          <button onClick={() => b.setPlacing(null)} aria-label={tr("Cancel placing")}><X className="size-4" /></button>
        </div>
      )}
      <ul className="-mr-1 flex-1 space-y-1 overflow-auto pr-1" data-catalog>
        {shown.map((v) => {
          const I = RENDERER_ICON[v.spec.renderer];
          const active = b.placing === v.versionId;
          return (
            <li key={v.versionId}>
              <button className={`flex w-full items-center gap-2 rounded-lg border-2 px-2 py-1 text-left text-sm ${active ? "border-line bg-glow" : "border-transparent hover:border-ink/40 hover:bg-sand"}`}
                onClick={() => b.setPlacing(active ? null : v.versionId)} aria-pressed={active} data-asset-key={v.key}>
                {v.spec.renderer === "sprite2d" ? <img src={fileUrl(companyId, v.spec.fileId)} alt="" className="size-6 object-contain" /> : <I className="size-5 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{tr.any(v.name)}</span><span className="block truncate text-[11px] opacity-60">{tr(RENDERER_LABEL[v.spec.renderer])} · {tr.lang === "en" ? v.kind.toLowerCase().replace("_", " ") : tr.code(v.kind)}</span></span>
              </button>
            </li>
          );
        })}
        {catalog.data && !shown.length && <li className="py-2 text-center text-xs opacity-60">{tr("No assets match.")}</li>}
      </ul>
      <ErrorText error={catalog.error} />
      <button className="btn mt-2" onClick={() => setUploading(true)}><CloudUpload className="size-4" aria-hidden /> {tr("Upload image or GLB")}</button>
      {uploading && (
        <UploadAsset companyId={companyId} onClose={() => setUploading(false)} onCreated={async (v) => {
          setUploading(false);
          addAssets({ [v.versionId]: v });
          b.setPlacing(v.versionId);
          await catalog.reload();
        }} />
      )}
    </aside>
  );
}

function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return <div role="alert" className="mt-1 text-xs text-alert">{errorText(error)}</div>;
}

async function isGlb(file: File) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head.length === 4 && String.fromCharCode(...head) === "glTF";
}

function workPoint(depth: number): InteractionPoint {
  return { id: "work", kind: "WORK", at: [0, 0, -(depth / 2 + 0.22)], facingDeg: 0, capacity: 1 };
}

/**
 * Owner art → new placeable asset. The browser only picks which form to show; the server decides
 * the file type from the bytes and validates the GLB (self-contained, no external URIs).
 */
function UploadAsset({ companyId, onCreated, onClose }: { companyId: string; onCreated: (v: OfficeAssetVersion) => void; onClose: () => void }) {
  const tr = useT();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"image" | "glb" | null>(null);
  const [model, setModel] = useState<UploadedFile | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [heightM, setHeightM] = useState(1);
  const [footW, setFootW] = useState(0.8);
  const [footD, setFootD] = useState(0.6);
  const [scale, setScale] = useState(1);
  const [yaw, setYaw] = useState(0);
  const [walkable, setWalkable] = useState(false);
  const [desk, setDesk] = useState(false);
  const [license, setLicense] = useState("owner-created");
  const [reading, setReading] = useState(false);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const a = useAction();
  const busy = reading || a.pending;
  const aspect = useRef(1);

  async function choose(f: File) {
    setFile(f);
    setUnreadable(null);
    setModel(null);
    setPreview(null);
    setMode(null);
    setName(f.name.replace(/\.[^.]+$/, "").slice(0, 80));
    if (await isGlb(f)) {
      setMode("glb");
      setReading(true);
      try {
        const up = await uploadFile(companyId, f, f.name);
        if (up.mime !== "model/gltf-binary") throw new Error(tr("The server did not recognise this file as a GLB model."));
        setModel(up);
        const bd = up.model?.bounds;
        if (bd) {
          const size: [number, number, number] = [bd.max[0] - bd.min[0], bd.max[1] - bd.min[1], bd.max[2] - bd.min[2]];
          // Models authored in centimetres come out ~100× too large; suggest a scale that fits a room.
          const s = Math.max(...size) > 8 ? 0.01 : 1;
          setScale(s);
          setFootW(Math.max(0.1, Math.min(20, Math.round(size[0] * s * 100) / 100)));
          setFootD(Math.max(0.1, Math.min(20, Math.round(size[2] * s * 100) / 100)));
        }
      } catch (e) {
        setUnreadable(errorText(e));
      } finally {
        setReading(false);
      }
    } else {
      setMode("image");
      try {
        const d = await decodeImage(f);
        aspect.current = d.width / d.height;
        setPreview(URL.createObjectURL(f));
        setFootW(Math.round(Math.min(3, Math.max(0.2, heightM * aspect.current)) * 100) / 100);
        setFootD(0.4);
      } catch (e) {
        setUnreadable(tr("This browser cannot read that image: {reason}", { reason: errorText(e) }));
      }
    }
  }
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function save() {
    if (!file || !mode) return;
    const created = await a.run(async () => {
      const points = desk ? [workPoint(footD)] : [];
      let spec: AssetSpec;
      let kind: string;
      if (mode === "glb") {
        if (!model) throw new Error(tr("Upload the model first."));
        spec = { renderer: "glb", fileId: model.id, footprint: [footW, footD], scale, yawOffsetDeg: yaw, toon: true, points, walkable };
        kind = desk ? "FURNITURE" : "DECORATION_3D";
      } else {
        const d = await decodeImage(file);
        const t = trimAndPivot(d.data);
        if (!t) throw new Error(tr("The image has no visible pixels."));
        const out = await encodeTrimmed(d.data, { ...t, pivot: { x: 0.5, y: 0 } });
        const up = await uploadFile(companyId, out.blob, file.name);
        if (!up.width || !up.height) throw new Error(tr("The server did not recognise this file as an image."));
        spec = { renderer: "sprite2d", fileId: up.id, pixelWidth: up.width, pixelHeight: up.height, heightMeters: heightM, pivot: { x: 0.5, y: 0 }, facing: "camera", footprint: [footW, footD], points, walkable };
        kind = desk ? "FURNITURE" : "DECORATION_2D";
      }
      const r = await api<{ assetId: string; assetVersionId: string; key: string }>(co(companyId, "/assets"), {
        method: "POST", body: { name: name || "Untitled", kind, spec, license: { type: license, source: file.name.slice(0, 300), attribution: "" } },
      });
      return { versionId: r.assetVersionId, assetId: r.assetId, key: r.key, name: name || "Untitled", kind, version: 1, spec };
    }, tr("Added {name}", { name: name || "Untitled" }));
    if (created) onCreated(created.value);
  }

  const num = (v: number, set: (n: number) => void, min: number, max: number, step: number, label: string) => (
    <Field label={label}><input type="number" className="input" value={v} min={min} max={max} step={step} onChange={(e) => set(Math.max(min, Math.min(max, Number(e.target.value) || min)))} /></Field>
  );

  return (
    <Drawer title={tr("New asset from your file")} error={a.error} dirty={!!file} onClose={onClose}
      intro={tr("PNG/WebP/JPG becomes a standing 2D prop; a self-contained .glb becomes a toon-shaded 3D model. Use art you made or have a license for.")}
      submit={{ label: tr("Create and place"), onSubmit: save, pending: a.pending, disabled: !mode || reading || !!unreadable || (mode === "glb" && !model) }}>
      <FileDropzone kind="asset" label={tr("Asset file")} file={file} onFile={(f) => void choose(f)} disabled={busy} className="min-h-40">
        {preview && <img src={preview} alt="" className="max-h-64 rounded border-2 border-ink/30 bg-[repeating-conic-gradient(#e9e1d4_0_25%,#fbf6ee_0_50%)] bg-[length:12px_12px]" />}
      </FileDropzone>
      {reading && <p className="flex items-center gap-1 text-xs opacity-75"><LoaderCircle className="size-4 animate-spin" aria-hidden /> {tr("Working…")}</p>}
      {unreadable && <div role="alert" className="text-xs text-alert">{unreadable}</div>}
      {mode === "glb" && model?.model && <div className="text-xs opacity-75">{tr("{meshes} meshes · {triangles} triangles", { meshes: model.model.meshes, triangles: model.model.triangles.toLocaleString("en-US") })}</div>}
      {mode && (
        <>
          <Field label={tr("Name")}><input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            {mode === "image" && num(heightM, setHeightM, 0.05, 10, 0.01, tr("Height in the office (m)"))}
            {mode === "glb" && num(scale, setScale, 0.001, 1000, 0.001, tr("Scale"))}
            {mode === "glb" && (
              <Field label={tr("Front faces")}>
                <select className="input" value={yaw} onChange={(e) => setYaw(Number(e.target.value))}>
                  <option value={0}>{tr("+Z (default)")}</option><option value={90}>{tr("turn 90°")}</option><option value={180}>{tr("turn 180°")}</option><option value={270}>{tr("turn 270°")}</option>
                </select>
              </Field>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {num(footW, setFootW, 0.1, 20, 0.01, tr("Footprint width (m)"))}
            {num(footD, setFootD, 0.1, 20, 0.01, tr("Footprint depth (m)"))}
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={walkable} onChange={(e) => setWalkable(e.target.checked)} /> {tr("People can walk over it (rug, wall art)")}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={desk} onChange={(e) => setDesk(e.target.checked)} /> {tr("It is a desk (adds a workstation)")}</label>
          <Field label={tr("License")}>
            <select className="input" value={license} onChange={(e) => setLicense(e.target.value)}>
              <option value="owner-created">{tr("I made it")}</option><option value="owner-licensed">{tr("I have a license")}</option><option value="generated">{tr("Generated with an image tool")}</option>
            </select>
          </Field>
        </>
      )}
    </Drawer>
  );
}

// ---------------------------------------------------------------- selection + problems

function SelectionPanel({ office, companyId, versions, problems }: { office: OfficeData; companyId: string; versions: Versions; problems: string[] }) {
  const tr = useT();
  const b = useBuilder();
  const data = b.data!;
  const obj = b.selectedId ? data.objects.find((o) => o.id === b.selectedId) : null;
  const v = obj ? versions.get(obj.assetVersionId) : undefined;
  const who = occupants(office);
  const ws = obj ? workstationsOn(data, obj.id) : [];
  const seated = ws.flatMap((w) => office.agents.filter((a) => a.workstationId === w.id).map((a) => ({ agent: a, ws: w })));
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const ref = useEnter<HTMLElement>({ x: 40, duration: 0.4 }, [b.selectedId ?? "none"]);
  useEffect(() => setConfirm(false), [b.selectedId]);

  const remove = async () => {
    if (!obj) return;
    if (seated.length && !confirm) return setConfirm(true);
    setErr(null);
    try {
      // Freeing a desk is a real, immediate change (the agent walks to the entrance); it is never implicit.
      for (const s of seated) await api(co(companyId, `/agents/${s.agent.id}/workstation`), { method: "PUT", body: { workstationId: null } });
      const cur = useBuilder.getState().data!;
      b.commit(deleteObject(cur, obj.id), null);
    } catch (e) {
      setErr(e);
    }
  };

  return (
    <aside ref={ref} className="card absolute top-20 right-3 bottom-3 z-40 flex w-[280px] flex-col gap-3 overflow-auto p-3 text-sm" aria-label={tr("Build inspector")}>
      {obj ? (
        <div className="space-y-2" data-selected-object={obj.id}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-lg font-black">{tr.any(obj.label ?? v?.name) || obj.id}</div>
              <div className="text-xs opacity-70">{v ? `${tr.any(v.name)} · ${tr(RENDERER_LABEL[v.spec.renderer])}` : tr("asset version missing")} · x {obj.position[0].toFixed(2)} z {obj.position[2].toFixed(2)}</div>
            </div>
            <button className="btn btn-icon" onClick={() => b.select(null)} aria-label={tr("Deselect")}><X className="size-4" /></button>
          </div>
          <div className="flex flex-wrap gap-1">
            <button className="btn btn-icon" onClick={() => b.commit(rotateObject(data, obj.id, -90))} aria-label={tr("Rotate 90° left")} title={tr("Rotate −90° (Shift+R)")}><RotateCcw className="size-4" /></button>
            <button className="btn !px-2 text-xs" onClick={() => b.commit(rotateObject(data, obj.id, -15))} aria-label={tr("Rotate 15° left")}>−15°</button>
            <button className="btn !px-2 text-xs" onClick={() => b.commit(rotateObject(data, obj.id, 15))} aria-label={tr("Rotate 15° right")}>+15°</button>
            <button className="btn btn-icon" onClick={() => b.commit(rotateObject(data, obj.id, 90))} aria-label={tr("Rotate 90° right")} title={tr("Rotate +90° (R)")}><RotateCw className="size-4" /></button>
            <button className="btn btn-icon" onClick={() => { const r = duplicateObject(data, versions, obj.id); if (r) b.commit(r.data, r.id); }} aria-label={tr("Duplicate")} title={tr("Duplicate (Ctrl+D)")}><Copy className="size-4" /></button>
            <button className="btn btn-icon btn-danger" onClick={remove} aria-label={tr("Delete")} title={tr("Delete (Del)")}><Trash className="size-4" /></button>
          </div>
          {ws.map((w) => <div key={w.id} className="text-xs"><span className="label">{tr("Workstation")}</span> {tr.any(w.label)}: <b>{who.get(w.id) ?? tr("free")}</b></div>)}
          {confirm && (
            <div role="alert" className="space-y-1 rounded-lg bg-coral/15 p-2 text-xs">
              <div>{tr(seated.length > 1 ? "{names} sit here. Unassign now (they walk to the entrance) and delete?" : "{names} sits here. Unassign now (they walk to the entrance) and delete?", { names: seated.map((s) => s.agent.name).join(", ") })}</div>
              <div className="flex gap-1"><button className="btn btn-danger" onClick={remove}>{tr("Unassign and delete")}</button><button className="btn" onClick={() => setConfirm(false)}>{tr("Cancel")}</button></div>
            </div>
          )}
          <ErrorText error={err} />
          <p className="text-[11px] opacity-65">{tr("Drag to move · R / Shift+R rotate · Ctrl+D duplicate · Del delete · Esc deselect")}</p>
        </div>
      ) : (
        <p className="text-xs opacity-75">{tr("Select furniture to move, rotate, duplicate or delete it. Pick an asset on the left to add one. Agents keep working in the published office while you edit.")}</p>
      )}
      <div data-problems={problems.length}>
        <div className="label mb-1 flex items-center gap-1">{problems.length ? <CircleAlert className="size-4 text-alert" aria-hidden /> : <Check className="size-4 text-teal" aria-hidden />} {problems.length ? tr(problems.length > 1 ? "{n} problems to fix before publishing" : "{n} problem to fix before publishing", { n: problems.length }) : tr("Ready to publish")}</div>
        <ul className="space-y-1 text-xs">
          {problems.slice(0, 12).map((p, i) => <li key={i} className="rounded bg-coral/10 px-1.5 py-0.5">{tr.any(p)}</li>)}
          {problems.length > 12 && <li className="opacity-60">{tr("…and {n} more", { n: problems.length - 12 })}</li>}
        </ul>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- keyboard + root

function useBuildKeys(versions: Versions) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (document.querySelector('[aria-modal="true"]')) return; // keys belong to the open drawer
      const s = useBuilder.getState();
      if (!s.active || !s.data) return;
      const mod = e.metaKey || e.ctrlKey;
      const id = s.selectedId;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) s.redo(); else s.undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); s.redo(); return; }
      if (e.key === "Escape") { s.setPlacing(null); s.select(null); return; }
      if (!id) return;
      if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); const r = duplicateObject(s.data, versions, id); if (r) s.commit(r.data, r.id); return; }
      if (!mod && e.key.toLowerCase() === "r") { e.preventDefault(); s.commit(rotateObject(s.data, id, e.shiftKey ? -90 : 90)); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && !mod) {
        const seatedHere = workstationsOn(s.data, id).some((w) => seatedIds.has(w.id));
        if (seatedHere) return; // needs the explicit confirm in the panel
        e.preventDefault();
        s.commit(deleteObject(s.data, id), null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [versions]);
}
/** Workstations with someone sitting there; kept in a module variable for the key handler. */
let seatedIds = new Set<string>();

export function BuildMode({ office, companyId, onDone }: { office: OfficeData; companyId: string; onDone: () => void }) {
  const data = useBuilder((s) => s.data);
  const extra = useBuilder((s) => s.extraAssets);
  const versionsRecord = useMemo(() => ({ ...extra, ...office.assets }), [extra, office.assets]);
  const versions = useMemo<Versions>(() => new Map(Object.entries(versionsRecord)), [versionsRecord]);
  const { problems } = useMemo(() => (data ? draftProblems(data, versions, office.agents) : { problems: [] as string[] }), [data, versions, office.agents]);
  seatedIds = new Set(office.agents.flatMap((a) => (a.workstationId ? [a.workstationId] : [])));
  useBuildKeys(versions);
  if (!data) return null;
  return (
    <>
      <BuildBar office={office} problems={problems} onDone={onDone} />
      <Catalog companyId={companyId} versions={versionsRecord} />
      <SelectionPanel office={office} companyId={companyId} versions={versions} problems={problems} />
    </>
  );
}
