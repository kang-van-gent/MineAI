"use client";
import { IMAGE_UPLOAD } from "@aicos/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileDropzone } from "@/components/dropzone";
import { Drawer } from "@/components/drawer";
import { useAction } from "@/components/ui";
import { api, co, uploadFile } from "@/lib/api";
import { getT } from "@/lib/i18n";
import { decodeImage, encodeTrimmed, removeBackground, transparencyRatio, trimAndPivot, type Decoded, type Trim } from "./image-tools";
import { useT } from "@/lib/prefs";

const DESK_HEIGHT = 0.74;

/**
 * One-image character import (spec §11.1). Everything before "Save" runs locally in the browser:
 * no external AI, nothing uploaded. Save uploads the original + processed PNG and creates a
 * versioned CHARACTER asset, optionally assigned to an agent (appearance only).
 */
export function AvatarImport({ companyId, agent, existingAssetId, onClose, onSaved }: {
  companyId: string;
  agent?: { id: string; name: string } | null;
  /** When set, saves as a new version of this character (same identity) and applies it. */
  existingAssetId?: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const tr = useT();
  const [file, setFile] = useState<File | null>(null);
  const [decoded, setDecoded] = useState<Decoded | null>(null);
  const [opaqueRatio, setOpaqueRatio] = useState(0);
  const [removeBg, setRemoveBg] = useState(false);
  const [tolerance, setTolerance] = useState(40);
  const [heightM, setHeightM] = useState(1.35);
  const [pivotX, setPivotX] = useState<number | null>(null);
  const [name, setName] = useState(agent?.name ?? "");
  const [license, setLicense] = useState<"owner-created" | "owner-licensed" | "generated">("owner-created");
  const [source, setSource] = useState("");
  const a = useAction();
  const busy = a.pending;
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!file) return;
    let stale = false; // another file was dropped while this one was still decoding
    setUnreadable(null);
    setDecoded(null);
    decodeImage(file).then((d) => {
      if (stale) return;
      setDecoded(d);
      const t = transparencyRatio(d.data);
      setOpaqueRatio(t);
      setRemoveBg(t < 0.02);
      setPivotX(null);
    }).catch((e) => !stale && setUnreadable(getT()("Could not read this image: {reason}", { reason: getT().any((e as Error).message) })));
    return () => { stale = true; };
  }, [file]);

  const processed = useMemo(() => (decoded ? (removeBg ? removeBackground(decoded.data, tolerance) : decoded.data) : null), [decoded, removeBg, tolerance]);
  const trim: Trim | null = useMemo(() => (processed ? trimAndPivot(processed) : null), [processed]);
  const pivot = trim ? { x: pivotX ?? trim.pivot.x, y: 0 } : { x: 0.5, y: 0 };

  useEffect(() => {
    const c = preview.current;
    if (!c || !processed || !trim) return;
    const g = c.getContext("2d")!;
    const W = c.width, H = c.height;
    // checkerboard
    for (let y = 0; y < H; y += 12) for (let x = 0; x < W; x += 12) { g.fillStyle = ((x + y) / 12) % 2 ? "#e9e1d4" : "#fbf6ee"; g.fillRect(x, y, 12, 12); }
    const ground = H - 28;
    const pxPerM = (ground - 20) / Math.max(heightM, 1.9);
    const drawH = heightM * pxPerM;
    const drawW = drawH * (trim.w / trim.h);
    const footX = W * 0.42;
    // desk reference at the same scale
    g.fillStyle = "rgba(72,127,118,0.35)";
    g.fillRect(W * 0.62, ground - DESK_HEIGHT * pxPerM, W * 0.3, DESK_HEIGHT * pxPerM);
    g.fillStyle = "#3F303E";
    g.font = "bold 11px system-ui";
    g.fillText(`${tr("desk")} ${DESK_HEIGHT} m`, W * 0.64, ground - DESK_HEIGHT * pxPerM - 6);
    const src = new OffscreenCanvas(processed.width, processed.height);
    src.getContext("2d")!.putImageData(processed, 0, 0);
    g.drawImage(src, trim.x, trim.y, trim.w, trim.h, footX - pivot.x * drawW, ground - drawH, drawW, drawH);
    g.strokeStyle = "#3F303E";
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(8, ground); g.lineTo(W - 8, ground); g.stroke();
    g.fillStyle = "#BD746C";
    g.beginPath(); g.arc(footX, ground, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#3F303E";
    g.fillText(`${heightM.toFixed(2)} m`, 8, 16);
  }, [processed, trim, heightM, pivot.x, tr]);

  async function save() {
    if (!file || !processed || !trim) return;
    const saved = await a.run(async () => {
      const out = await encodeTrimmed(processed, trim);
      const up = await uploadFile(companyId, out.blob, `${name || "avatar"}.png`);
      // Keep the untouched original too (for later correction), when it fits the upload limit.
      const original = file.size <= IMAGE_UPLOAD.maxBytes ? await uploadFile(companyId, file, file.name).catch(() => null) : null;
      const spec = {
        renderer: "character2d", fileId: up.id, originalFileId: original?.id ?? null, pixelWidth: up.width, pixelHeight: up.height,
        heightMeters: heightM, pivot, directionMode: "billboard-y",
      };
      const lic = { type: license, source: source || (license === "generated" ? "image generator (rights depend on its terms)" : "owner upload"), attribution: "" };
      if (existingAssetId) {
        await api(co(companyId, `/assets/${existingAssetId}/versions`), { method: "POST", body: { spec, license: lic, apply: true } });
      } else {
        await api(co(companyId, "/assets/characters"), { method: "POST", body: { name: name || "Character", spec, license: lic, ...(agent ? { assignToAgentId: agent.id } : {}) } });
      }
    }, agent ? tr("New avatar for {name} saved", { name: agent.name }) : tr("Character saved"));
    if (saved) onSaved();
  }

  return (
    <Drawer name={tr("Import avatar")} title={existingAssetId ? tr("Replace character image") : agent ? tr("New avatar for {name}", { name: agent.name }) : tr("Import character")}
      intro={tr("One PNG/WebP/JPG becomes a 2D character in the office. Processing happens in your browser: no external AI, nothing is uploaded until you save. Motion is simple whole-image movement (bob, tilt, jump), not articulated animation.")}
      submit={{ label: existingAssetId ? tr("Save as new version") : agent ? tr("Save and assign to {name}", { name: agent.name }) : tr("Save to library"), onSubmit: save, pending: busy, disabled: !trim }}
      error={a.error} dirty={!!file} onClose={onClose}>
        <div className="grid gap-4 @2xl:grid-cols-[1fr_280px]">
          <div>
            <FileDropzone kind="image" label={tr("Character image")} file={file} onFile={setFile} disabled={busy} className="min-h-[340px] text-sm">
              {decoded && <canvas ref={preview} width={420} height={340} className="max-w-full rounded-lg" aria-label={tr("Preview at office scale")} />}
            </FileDropzone>
            {decoded && <div className="mt-1 text-xs opacity-70">{decoded.width}×{decoded.height}px · {tr("{n}% transparent", { n: Math.round(opaqueRatio * 100) })}{trim ? ` · ${tr("trimmed to {size}px", { size: `${trim.w}×${trim.h}` })}` : ""}</div>}
          </div>
          <div className="space-y-3 text-sm">
            {!existingAssetId && (
              <label className="block space-y-1"><span className="label">{tr("Name")}</span>
                <input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
              </label>
            )}
            {decoded && opaqueRatio < 0.02 && (
              <div className="rounded-lg border-2 border-ink/30 bg-cream/60 p-2 text-xs">
                {tr("This image has no transparent background.")}
                <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)} /> {tr("Remove plain background (local)")}</label>
                {removeBg && (
                  <label className="mt-1 block"><span className="label">{tr("Tolerance")} {tolerance}</span>
                    <input type="range" min={5} max={120} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} className="w-full" />
                  </label>
                )}
                <div className="mt-1 opacity-70">{tr("Works for flat backgrounds. For busy photos, use a transparent PNG instead.")}</div>
              </div>
            )}
            <label className="block"><span className="label">{tr("Height in office")} {heightM.toFixed(2)} m</span>
              <input type="range" min={0.6} max={2.2} step={0.05} value={heightM} onChange={(e) => setHeightM(Number(e.target.value))} className="w-full" />
            </label>
            <label className="block"><span className="label">{tr("Feet position: {n}% from left", { n: Math.round(pivot.x * 100) })}</span>
              <input type="range" min={0} max={1} step={0.01} value={pivot.x} onChange={(e) => setPivotX(Number(e.target.value))} className="w-full" disabled={!trim} />
            </label>
            <label className="block space-y-1"><span className="label">{tr("Rights")}</span>
              <select className="input" value={license} onChange={(e) => setLicense(e.target.value as typeof license)}>
                <option value="owner-created">{tr("I made it")}</option>
                <option value="owner-licensed">{tr("I have a license")}</option>
                <option value="generated">{tr("Generated with an image tool")}</option>
              </select>
            </label>
            <label className="block space-y-1"><span className="label">{tr("Source / note (optional)")}</span>
              <input className="input" value={source} maxLength={300} onChange={(e) => setSource(e.target.value)} placeholder={tr("artist, pack, or tool name")} />
            </label>
            {unreadable && <div role="alert" className="text-xs text-alert">{unreadable}</div>}
            {decoded && !trim && <div className="text-xs text-alert">{tr("Nothing visible left: lower the tolerance or turn background removal off.")}</div>}
          </div>
        </div>
    </Drawer>
  );
}
