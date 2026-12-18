import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../lib/api";
import { clampWidth } from "../lib/resize";
import { toast, useToasts } from "../lib/toast";

const reset = () => useToasts.setState({ items: [] });
beforeEach(reset);
afterEach(reset);

describe("toasts", () => {
  it("shows the newest three first", () => {
    for (const t of ["a", "b", "c", "d"]) toast.ok(t);
    expect(useToasts.getState().items.map((t) => t.text)).toEqual(["d", "c", "b"]);
  });

  it("restarts a repeated message instead of stacking it", () => {
    toast.ok("Saved");
    const first = useToasts.getState().items[0]!.id;
    toast.ok("Saved");
    expect(useToasts.getState().items).toHaveLength(1);
    expect(useToasts.getState().items[0]!.id).not.toBe(first);
  });

  it("explains API errors and keeps them longer than confirmations", () => {
    toast.ok("Saved");
    toast.error(new ApiError(409, { code: "CONFLICT", message: "already exists" }));
    const [error, ok] = useToasts.getState().items;
    expect(error).toMatchObject({ kind: "error", text: "CONFLICT: already exists" });
    expect(error!.ms).toBeGreaterThan(ok!.ms);
    toast.dismiss(error!.id);
    expect(useToasts.getState().items).toEqual([ok]);
  });
});

describe("panel width", () => {
  it("stays between the limits, and the minimum wins in a tiny window", () => {
    expect([clampWidth(100, 360, 900), clampWidth(500.4, 360, 900), clampWidth(5000, 360, 900), clampWidth(500, 360, 200)]).toEqual([360, 500, 900, 360]);
  });
});
