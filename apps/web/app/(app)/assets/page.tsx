"use client";
import { useEffect, useState } from "react";
import { FileDropzone } from "@/components/dropzone";
import { Drawer } from "@/components/drawer";
import { Badge, ErrorBox, Field, Section, useAction } from "@/components/ui";
import { decodeImage, encodeTrimmed, trimAndPivot } from "@/components/office/image-tools";
import { api, co, fileUrl, fmtTime, uploadFile } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { useT } from "@/lib/prefs";

/** Replace a built-in procedural asset with owner art (new immutable version; the office stays pinned until applied). */
function ReplaceWithImage({ companyId, asset, onDone, onClose }: { companyId: string; asset: any; onDone: () => void; onClose: () => void }) {
  const tr = useT();
  const current = asset.versions.find((v: any) => v.id === asset.currentVersionId) ?? asset.versions[0];
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [heightM, setHeightM] = useState<number>(() => Math.max(0.3, Math.min(3, Math.max(...(current.spec.parts ?? [{ at: [0, 1, 0], size: [0, 0, 0] }]).map((p: any) => p.at[1] + p.size[1] / 2)))));
  const [apply, setApply] = useState(true);
  const [license, setLicense] = useState("owner-created");
  const a = useAction();

  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  async function save() {
    if (!file) return;
    const saved = await a.run(async () => {
      const d = await decodeImage(file);
      const t = trimAndPivot(d.data);
      if (!t) throw new Error(tr("The image has no visible pixels."));
      const out = await encodeTrimmed(d.data, { ...t, pivot: { x: 0.5, y: 0 } });
      const up = await uploadFile(companyId, out.blob, file.name);
      // Keep footprint and interaction points, so workstations on this furniture keep working.
      const spec = {
        renderer: "sprite2d", fileId: up.id, pixelWidth: up.width, pixelHeight: up.height, heightMeters: heightM, pivot: { x: 0.5, y: 0 },
        facing: "camera", footprint: current.spec.footprint, points: current.spec.points ?? [], walkable: current.spec.walkable ?? false,
      };
      await api(co(companyId, `/assets/${asset.id}/versions`), { method: "POST", body: { spec, apply, license: { type: license, source: file.name, attribution: "" } } });
    }, tr("Saved a new version of {name}", { name: tr.any(asset.name) }));
    if (saved) onDone();
  }

  return (
    <Drawer title={tr("Replace {name}", { name: tr.any(asset.name) })} submit={{ label: tr("Save version"), onSubmit: save, pending: a.pending, disabled: !file }} error={a.error} dirty={!!file} onClose={onClose}
      intro={tr("Use a PNG with a transparent background, drawn from the office's camera angle (about 45° from the side, 35° from above). The image is shown facing the camera, standing on the furniture's footprint. Its walk-blocking footprint and seat points stay the same.")}>
      <FileDropzone kind="cutout" label={tr("Furniture image")} file={file} onFile={setFile} disabled={a.pending} className="min-h-40">
        {preview && <img src={preview} alt="" className="max-h-64 rounded border-2 border-ink/30 bg-[repeating-conic-gradient(#e9e1d4_0_25%,#fbf6ee_0_50%)] bg-[length:12px_12px]" />}
      </FileDropzone>
      <label className="block"><span className="label">{tr("Height of the art in the office")} {heightM.toFixed(2)} m</span>
        <input type="range" min={0.2} max={3} step={0.05} value={heightM} onChange={(e) => setHeightM(Number(e.target.value))} className="w-full" />
      </label>
      <Field label={tr("Rights")}>
        <select className="input" value={license} onChange={(e) => setLicense(e.target.value)}>
          <option value="owner-created">{tr("I made it")}</option><option value="owner-licensed">{tr("I have a license")}</option><option value="generated">{tr("Generated with an image tool")}</option>
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={apply} onChange={(e) => setApply(e.target.checked)} /> {tr("Use it in the office now (publishes a new layout revision)")}</label>
    </Drawer>
  );
}

export default function AssetStudioPage() {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const canEdit = useMembership()?.role === "OWNER";
  const assets = useCompanyData<any[]>("/assets");
  const [replacing, setReplacing] = useState<any>(null);
  const act = useAction();
  const props = (assets.data ?? []).filter((a) => a.kind !== "CHARACTER");

  const use = (assetId: string, versionId: string) => act.run(async () => {
    await api(co(companyId, `/assets/${assetId}/apply`), { method: "POST", body: { assetVersionId: versionId } });
    await assets.reload();
  }, tr("The office now uses this version"));

  return (
    <Section title={tr("Asset Studio")}>
      <p className="mb-3 text-sm opacity-80">
        {tr("The starter office is built-in toon geometry, so it works without any art. Replace any piece with your own image: each replacement is a new version, the office keeps using the pinned version until you apply it, and you can switch back at any time.")}
      </p>
      <ErrorBox error={assets.error} />
      <table className="grid-table">
        <thead><tr><th>{tr("Asset")}</th><th>{tr("Kind")}</th><th>{tr("Versions")}</th><th>{tr("In office")}</th><th /></tr></thead>
        <tbody>
          {props.map((a) => (
            <tr key={a.id}>
              <td><b>{tr.any(a.name)}</b><div className="text-xs opacity-60">{a.key}</div></td>
              <td><Badge value={a.kind} /></td>
              <td>
                <ul className="space-y-1">
                  {a.versions.map((v: any) => (
                    <li key={v.id} className="flex flex-wrap items-center gap-1 text-xs">
                      <b>v{v.version}</b>
                      <span>{v.spec.renderer === "procedural" ? tr("toon geometry") : tr("image")}</span>
                      {v.spec.renderer === "sprite2d" && <img src={fileUrl(companyId, v.spec.fileId)} alt="" className="h-6" />}
                      {v.id === a.currentVersionId && <Badge value="CURRENT" />}
                      <span className="opacity-60">{v.license?.type && tr.code(v.license.type)} · {fmtTime(v.createdAt)}</span>
                      {canEdit && v.placedInLayout === 0 && <button className="underline" disabled={act.pending} onClick={() => use(a.id, v.id)}>{tr("use in office")}</button>}
                    </li>
                  ))}
                </ul>
              </td>
              <td>{a.versions.reduce((n: number, v: any) => n + v.placedInLayout, 0)}</td>
              <td>{canEdit && <button className="btn" onClick={() => setReplacing(a)}>{tr("Replace with image…")}</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {replacing && <ReplaceWithImage companyId={companyId} asset={replacing} onClose={() => setReplacing(null)} onDone={() => { setReplacing(null); void assets.reload(); }} />}
    </Section>
  );
}
