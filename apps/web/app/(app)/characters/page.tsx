"use client";
import { useState } from "react";
import { AvatarImport } from "@/components/office/AvatarImport";
import { Drawer } from "@/components/drawer";
import { Badge, Empty, ErrorBox, Field, Section, useAction } from "@/components/ui";
import { api, co, fileUrl, fmtTime } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { useT } from "@/lib/prefs";
import { toast } from "@/lib/toast";

const PROMPT = "Original full-body 2D chibi anime office employee, [role/personality/outfit], three-quarter front view, standing neutral pose, both feet fully visible, clear silhouette, bold dark brown outlines, warm muted retro palette, cel shading, transparent background, centered with even padding, no text, no props obstructing body, no floor shadow, consistent game sprite proportions.";

function AssignDrawer({ companyId, character, versionId, agents, onClose, onSaved }: { companyId: string; character: any; versionId: string; agents: any[]; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const a = useAction();
  const [agentId, setAgentId] = useState("");
  const save = async () => {
    const who = agents.find((x) => x.id === agentId)?.name ?? "";
    if (await a.run(() => api(co(companyId, `/agents/${agentId}/character`), { method: "PUT", body: { assetVersionId: versionId } }), tr("{character} assigned to {name}", { character: character.name, name: who }))) onSaved();
  };
  return (
    <Drawer title={tr("Assign {name}", { name: character.name })} intro={tr("Changing the avatar never changes the agent's tasks, memory, role or runtime.")} submit={{ label: tr("Assign"), onSubmit: save, pending: a.pending, disabled: !agentId }} error={a.error} onClose={onClose}>
      <Field label={tr("Agent")}>
        <select className="input" value={agentId} onChange={(e) => setAgentId(e.target.value)}><option value="">{tr("— choose —")}</option>{agents.map((x) => <option key={x.id} value={x.id}>{x.name} ({tr.any(x.role)})</option>)}</select>
      </Field>
    </Drawer>
  );
}

export default function CharacterStudioPage() {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const canEdit = useMembership()?.role === "OWNER";
  const chars = useCompanyData<any[]>("/assets?kind=CHARACTER");
  const agents = useCompanyData<any[]>("/agents");
  const [importing, setImporting] = useState<{ assetId?: string } | null>(null);
  const [assigning, setAssigning] = useState<{ character: any; versionId: string } | null>(null);
  const reload = () => { void chars.reload(); void agents.reload(); };
  const copyPrompt = () => navigator.clipboard.writeText(PROMPT).then(() => toast.ok(tr("Prompt copied")), toast.error);

  return (
    <div className="space-y-4">
      <Section title={tr("Character Studio")} actions={canEdit && <button className="btn btn-primary" onClick={() => setImporting({})}>{tr("Import image…")}</button>}>
        <p className="mb-3 text-sm opacity-80">
          {tr("One PNG/WebP/JPG becomes an office character: trimmed, feet-anchored, with simple whole-image motion. Agents without a character use a generated placeholder. Assigning a character changes appearance only.")}
        </p>
        <ErrorBox error={chars.error} />
        {chars.data && !chars.data.length && <Empty>{tr("No imported characters yet.")}</Empty>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(chars.data ?? []).map((c) => {
            const cur = c.versions.find((v: any) => v.id === c.currentVersionId) ?? c.versions[0];
            const users = (agents.data ?? []).filter((a) => c.versions.some((v: any) => v.id === a.characterVersionId));
            return (
              <div key={c.id} className="card flex gap-3 p-3">
                <div className="flex h-28 w-20 shrink-0 items-end justify-center rounded-lg border-2 border-line bg-[repeating-conic-gradient(#e9e1d4_0_25%,#fbf6ee_0_50%)] bg-[length:12px_12px]">
                  {cur && <img src={fileUrl(companyId, cur.spec.fileId)} alt={c.name} className="max-h-full max-w-full object-contain" />}
                </div>
                <div className="min-w-0 flex-1 space-y-1 text-sm">
                  <div className="font-black">{c.name}</div>
                  <div className="text-xs opacity-70">v{cur?.version} · {cur?.spec.heightMeters} m · {cur?.license?.type && tr.code(cur.license.type)} · {fmtTime(cur?.createdAt)}</div>
                  <div className="flex flex-wrap gap-1">{users.length ? users.map((a) => <Badge key={a.id} value={a.name} text />) : <span className="text-xs opacity-60">{tr("not assigned")}</span>}</div>
                  {canEdit && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      <button className="btn" onClick={() => setAssigning({ character: c, versionId: cur.id })} aria-label={tr("Assign {name}", { name: c.name })}>{tr("Assign to…")}</button>
                      <button className="btn" onClick={() => setImporting({ assetId: c.id })}>{tr("Replace image")}</button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title={tr("Making your own art (optional)")}>
        <p className="mb-2 text-sm opacity-80">
          {tr("Any image tool or artist works. Copy this prompt and replace the bracket. Check the tool's terms for usage rights, and keep characters original (no existing game or anime characters).")}
        </p>
        <pre className="rounded-lg border-2 border-ink/30 bg-field p-2 text-xs whitespace-pre-wrap">{PROMPT}</pre>
        <button className="btn mt-2" onClick={copyPrompt}>{tr("Copy prompt")}</button>
      </Section>

      {importing && (
        <AvatarImport companyId={companyId} existingAssetId={importing.assetId ?? null} onClose={() => setImporting(null)} onSaved={() => { setImporting(null); reload(); }} />
      )}
      {assigning && <AssignDrawer companyId={companyId} {...assigning} agents={agents.data ?? []} onClose={() => setAssigning(null)} onSaved={() => { setAssigning(null); reload(); }} />}
    </div>
  );
}
