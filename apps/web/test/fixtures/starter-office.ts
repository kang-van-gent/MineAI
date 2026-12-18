import { AssetSpecSchema } from "@aicos/contracts";
import { buildStarterLayout, STARTER_ASSETS } from "../../../../packages/engine/src/office-starter";
import type { OfficeAgent, OfficeData } from "../../components/office/store";

export const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;

export function starterOffice(agents: Partial<OfficeAgent>[]): OfficeData {
  const refs = new Map(STARTER_ASSETS.map((a, i) => [a.key, { assetId: uuid(100 + i), versionId: uuid(200 + i) }]));
  const assets: OfficeData["assets"] = {};
  STARTER_ASSETS.forEach((a, i) => {
    const spec = AssetSpecSchema.parse({ renderer: "procedural", footprint: a.footprint, parts: a.parts, points: a.points ?? [], walkable: a.walkable ?? false });
    assets[uuid(200 + i)] = { versionId: uuid(200 + i), assetId: uuid(100 + i), key: a.key, name: a.name, kind: a.kind, version: 1, spec };
  });
  return {
    layout: { id: uuid(1), name: "Main", revision: 1, data: buildStarterLayout(refs) },
    assets,
    agents: agents.map((a, i) => ({
      id: uuid(900 + i), name: `A${i}`, role: "r", status: "ACTIVE", executionStatus: "IDLE", workstationId: null, characterVersionId: null,
      version: 1, department: null, openTasks: 0, ...a,
    })),
    company: { controlState: "RUNNING", controlReason: null, isDemo: true },
  };
}

