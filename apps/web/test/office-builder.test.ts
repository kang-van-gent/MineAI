import { quatYawDeg } from "@aicos/contracts";
import { describe, expect, it } from "vitest";
import { addObject, deleteObject, draftProblems, duplicateObject, moveObject, rotateObject, snapTo, uniqueId, type Versions } from "../components/office/builder-ops";
import { starterOffice } from "./fixtures/starter-office";

function setup() {
  const office = starterOffice([{ name: "Kai", workstationId: "research-1" }]);
  const versions: Versions = new Map(Object.entries(office.assets));
  const byKey = (k: string) => Object.values(office.assets).find((v) => v.key === k)!;
  return { office, versions, byKey, data: office.layout.data };
}

describe("build mode edits", () => {
  it("the starter layout is valid and the helpers are pure", () => {
    const { data, versions, office } = setup();
    expect(draftProblems(data, versions, office.agents).problems).toEqual([]);
    const before = JSON.stringify(data);
    moveObject(data, "plant-front", { x: 1, z: 1 });
    rotateObject(data, "copier", 90);
    deleteObject(data, "copier");
    expect(JSON.stringify(data)).toBe(before);
  });

  it("adding a desk creates an assignable workstation; deleting it removes it", () => {
    const { data, versions, byKey } = setup();
    const desk = byKey("desk.research");
    const r = addObject(data, versions, desk.versionId, { x: 9.5, z: 9.0 }, 90);
    expect(r.id).toBe("desk.research");
    const ws = r.data.workstations.filter((w) => w.objectId === r.id);
    expect(ws).toHaveLength(1);
    expect(ws[0]).toMatchObject({ pointId: "work" });
    expect(Math.round(quatYawDeg(r.data.objects.at(-1)!.rotation))).toBe(90);
    const again = addObject(r.data, versions, desk.versionId, { x: 2, z: 2 });
    expect(again.id).toBe("desk.research-2");
    const gone = deleteObject(again.data, r.id);
    expect(gone.workstations.some((w) => w.objectId === r.id)).toBe(false);
  });

  it("reports overlaps and removed occupied desks like the server does", () => {
    const { data, versions, office } = setup();
    const moved = moveObject(data, "copier", { x: 2.35, z: 5.35 }); // onto research desk 1
    const p = draftProblems(moved, versions, office.agents);
    expect(p.colliding.has("copier")).toBe(true);
    expect(p.colliding.has("research-desk-1")).toBe(true);
    expect(p.problems.join("\n")).toMatch(/overlap/);
    const removed = draftProblems(deleteObject(data, "research-desk-1"), versions, office.agents);
    expect(removed.problems.join("\n")).toContain("Kai sits");
  });

  it("rotates in steps, duplicates with an offset and snaps to the grid", () => {
    const { data, versions } = setup();
    let d = rotateObject(data, "copier", 90);
    d = rotateObject(d, "copier", 90);
    expect(Math.round(quatYawDeg(d.objects.find((o) => o.id === "copier")!.rotation))).toBe(180);
    const dup = duplicateObject(d, versions, "copier")!;
    const src = d.objects.find((o) => o.id === "copier")!;
    const copy = dup.data.objects.find((o) => o.id === dup.id)!;
    expect(copy.position[0]).toBeCloseTo(src.position[0] + 0.75);
    expect(Math.round(Math.abs(quatYawDeg(copy.rotation)))).toBe(180);
    expect(snapTo(1.13, 0.25)).toBe(1.25);
    expect(snapTo(1.13, 0.5)).toBe(1);
    expect(snapTo(1.12345, 0)).toBe(1.123);
    expect(uniqueId("Plant Pot!", ["plant-pot"])).toBe("plant-pot-2");
  });
});
