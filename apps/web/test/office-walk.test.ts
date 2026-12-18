import { yawQuat } from "@aicos/contracts";
import { lineOfSight } from "@aicos/company-core/nav";
import { describe, expect, it } from "vitest";
import { along, navGridFor, ownerSlots, planGoals, routeTo } from "../components/office/walk";
import { starterOffice, uuid } from "./fixtures/starter-office";

describe("office walking (derived from persisted state only)", () => {
  it("seats agents at their workstation and lines up the rest near the spawn", () => {
    const office = starterOffice([{ workstationId: "research-1" }, {}, { workstationId: "gone" }]);
    const g = planGoals(office);
    expect(g.get(uuid(900))).toMatchObject({ kind: "seat", missingSeat: false });
    expect(g.get(uuid(901))).toMatchObject({ kind: "spawn", missingSeat: false });
    expect(g.get(uuid(902))).toMatchObject({ kind: "spawn", missingSeat: true });
    expect(g.get(uuid(901))!.x).not.toBe(g.get(uuid(902))!.x); // distinct standing spots
  });

  it("sends WAITING_HUMAN agents to the owner point up to its capacity, in a stable order", () => {
    const office = starterOffice([0, 1, 2, 3].map((i) => ({ workstationId: `research-${i + 1}`, executionStatus: "WAITING_HUMAN" })));
    const slots = ownerSlots(office.layout.data, office.assets);
    expect(slots).toHaveLength(3); // the starter owner point has capacity 3
    const human = new Map(office.agents.map((a) => [a.id, { anim: "human" as const }]));
    const g = planGoals(office, human);
    const kinds = office.agents.map((a) => g.get(a.id)!.kind);
    expect(kinds).toEqual(["owner", "owner", "owner", "seat"]);
    // Distinct slots; the walker's fallback is its own desk.
    expect(new Set(office.agents.slice(0, 3).map((a) => `${g.get(a.id)!.x},${g.get(a.id)!.z}`)).size).toBe(3);
    expect(planGoals(office, human)).toEqual(g); // deterministic
  });

  it("routes from a desk to the owner point around furniture", () => {
    const office = starterOffice([{ workstationId: "research-1" }]);
    const grid = navGridFor(office);
    const seat = planGoals(office).get(uuid(900))!;
    const owner = planGoals(office, new Map([[uuid(900), { anim: "human" as const }]])).get(uuid(900))!;
    const r = routeTo(grid, seat, owner);
    expect(r.blocked).toBe(false);
    expect(r.path[0]).toMatchObject({ x: seat.x, z: seat.z });
    expect(r.path.at(-1)).toMatchObject({ x: owner.x, z: owner.z });
    // Middle legs never cross furniture (first/last legs step into tucked seats).
    for (let i = 1; i < r.path.length - 2; i++) expect(lineOfSight(grid, r.path[i]!.x, r.path[i]!.z, r.path[i + 1]!.x, r.path[i + 1]!.z)).toBe(true);
  });

  it("falls back to a standing spot when the goal is boxed in", () => {
    const office = starterOffice([{ workstationId: "research-1" }]);
    // Surround research desk 1 with lockers so its seat is sealed off.
    const locker = Object.values(office.assets).find((v) => v.key === "locker.tall")!;
    const desk = office.layout.data.objects.find((o) => o.id === "research-desk-1")!;
    const [x, , z] = desk.position;
    const ring: [number, number, number][] = [[-1.2, 0, -1.6], [-0.6, 0, -1.6], [0, 0, -1.6], [0.6, 0, -1.6], [1.2, 0, -1.6], [-1.2, 0, -1.1], [1.2, 0, -1.1], [-1.2, 0, -0.6], [1.2, 0, -0.6]];
    ring.forEach(([dx, , dz], i) => office.layout.data.objects.push({
      id: `block-${i}`, assetId: locker.assetId, assetVersionId: locker.versionId, floorId: "main", position: [x + dx, 0, z + dz], rotation: yawQuat(0), scale: [1, 1, 1],
    }));
    const grid = navGridFor(office);
    const goal = planGoals(office).get(uuid(900))!;
    const r = routeTo(grid, { x: 6, z: 9.2 }, goal);
    expect(r.blocked).toBe(true);
    expect(r.path.at(-1)).toMatchObject(goal.fallback);
  });

  it("walks along a polyline by distance", () => {
    const p = [{ x: 0, z: 0 }, { x: 3, z: 0 }, { x: 3, z: 4 }];
    expect(along(p, 1.5)).toMatchObject({ x: 1.5, z: 0, done: false, dx: 1, dz: 0 });
    expect(along(p, 5)).toMatchObject({ x: 3, z: 2, done: false, dx: 0, dz: 1 });
    expect(along(p, 99)).toMatchObject({ x: 3, z: 4, done: true });
    expect(along([{ x: 1, z: 1 }], 0)).toMatchObject({ x: 1, z: 1, done: true });
  });
});
