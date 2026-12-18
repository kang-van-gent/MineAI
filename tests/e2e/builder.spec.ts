import { expect, test, type Page } from "@playwright/test";
import { call, clickWorld, crateGlb, figurePng, giveFiles, login, openOffice, project } from "./fixtures";

/** Office Builder: draft → validate → publish, all through the UI. */
test.describe.configure({ mode: "serial" });

// Unobstructed from the default camera (nothing taller stands in front of it).
const PLANT = { x: 10.6, z: 7.0 };

async function draftObject(page: Page, id: string) {
  const d = (await call(page, "/office/draft")).body;
  return d.data.objects.find((o: any) => o.id === id) as { position: [number, number, number]; assetVersionId: string } | undefined;
}
const saved = (page: Page) => expect(page.locator('[data-save-state="saved"]')).toBeVisible({ timeout: 15_000 });

async function enterBuild(page: Page) {
  await page.getByRole("button", { name: "Build" }).click();
  await expect(page.getByRole("toolbar", { name: "Build mode" })).toBeVisible();
  await expect(page.locator("[data-catalog] button").first()).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await login(page);
  await openOffice(page);
});

test("place, drag, undo/redo, collide and publish a plant", async ({ page }) => {
  const rev0 = (await call(page, "/office")).body.layout.revision;
  await enterBuild(page);

  await page.locator('[data-asset-key="plant.pot"]').click();
  await clickWorld(page, PLANT.x, 0, PLANT.z);
  await expect(page.locator('[data-selected-object="plant.pot"]')).toBeVisible();
  await saved(page);
  await expect(page.locator('[data-problems="0"]')).toBeVisible();
  const placed = (await draftObject(page, "plant.pot"))!;
  expect(Math.abs(placed.position[0] - 10.5) + Math.abs(placed.position[2] - 7.0)).toBeLessThan(0.01); // 0.25 m snap

  // Drag it 1.2 m toward the camera.
  const from = await project(page, PLANT.x, 0.2, PLANT.z);
  const to = await project(page, PLANT.x, 0.2, PLANT.z + 1.2);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await saved(page);
  await expect.poll(async () => (await draftObject(page, "plant.pot"))!.position[2]).toBeCloseTo(8.25, 1);

  await page.keyboard.press("Control+z");
  await saved(page);
  await expect.poll(async () => (await draftObject(page, "plant.pot"))!.position[2]).toBeCloseTo(7.0, 1);
  await page.keyboard.press("Control+Shift+z");
  await saved(page);
  await expect.poll(async () => (await draftObject(page, "plant.pot"))!.position[2]).toBeCloseTo(8.25, 1);

  // A second plant on top of a desk is an overlap: reported, highlighted, and publishing is blocked.
  await page.locator('[data-asset-key="plant.pot"]').click();
  await clickWorld(page, 9.2, 0, 7.95);
  await expect(page.locator('[data-problems="0"]')).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Build inspector" })).toContainText(/overlap/i);
  await expect(page.getByRole("button", { name: "Publish" })).toBeDisabled();
  await page.keyboard.press("Control+z");
  await expect(page.locator('[data-problems="0"]')).toBeVisible();
  await saved(page);

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("toolbar", { name: "Build mode" })).toBeHidden({ timeout: 20_000 });
  await expect(page.locator(`[data-layout-revision="${rev0 + 1}"]`)).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await openOffice(page);
  await expect(page.locator(`[data-layout-revision="${rev0 + 1}"]`)).toBeVisible();
  const office = (await call(page, "/office")).body;
  expect(office.layout.data.objects.find((o: any) => o.id === "plant.pot")?.position[2]).toBeCloseTo(8.25, 1);
  expect((await call(page, "/office/draft")).body.hasDraft).toBe(false);
});

test("upload a GLB model and a 2D prop, place both and publish", async ({ page }) => {
  const rev0 = (await call(page, "/office")).body.layout.revision;
  await enterBuild(page);
  const catalog = page.getByRole("complementary", { name: "Asset catalog" });
  const form = page.getByRole("dialog", { name: "New asset from your file" });

  await catalog.getByRole("button", { name: "Upload image or GLB" }).click();
  // Browsers usually report no type for .glb, so it has to be recognised by its name.
  await giveFiles(form.getByRole("button", { name: "Asset file" }), "drop", { name: "crate.glb", mimeType: "", buffer: crateGlb() });
  await expect(form).toContainText("12 triangles");
  await form.getByLabel("Name", { exact: true }).fill("E2E crate");
  await form.getByRole("button", { name: "Create and place" }).click();
  await expect(catalog).toContainText("Click the floor to place");
  await clickWorld(page, 1.3, 0, 3.8);
  await expect(page.locator('[data-selected-object^="model.e2e-crate"]')).toBeVisible();
  await expect(page.getByText("model failed to load")).toHaveCount(0);

  await catalog.getByRole("button", { name: "Upload image or GLB" }).click();
  await form.locator('input[type="file"]').setInputFiles({ name: "poster.png", mimeType: "image/png", buffer: figurePng() });
  await form.getByLabel("Name", { exact: true }).fill("E2E poster");
  await form.getByRole("button", { name: "Create and place" }).click();
  await expect(catalog).toContainText("Click the floor to place");
  await clickWorld(page, 8.0, 0, 9.3);
  await expect(page.locator('[data-selected-object^="prop.e2e-poster"]')).toBeVisible();
  await saved(page);
  await expect(page.locator('[data-problems="0"]')).toBeVisible();
  await page.screenshot({ path: "test-results/builder-uploads.png" });

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.locator(`[data-layout-revision="${rev0 + 1}"]`)).toBeVisible({ timeout: 20_000 });
  const office = (await call(page, "/office")).body;
  const renderers = office.layout.data.objects.map((o: any) => office.assets[o.assetVersionId]?.spec.renderer);
  expect(renderers).toContain("glb");
  expect(renderers).toContain("sprite2d");
});

test("deleting an occupied desk asks first, frees the seat, and the layout publishes", async ({ page }) => {
  const office = (await call(page, "/office")).body;
  const juno = office.agents.find((a: any) => a.name === "Juno");
  const ws = office.layout.data.workstations.find((w: any) => w.id === juno.workstationId);
  const desk = office.layout.data.objects.find((o: any) => o.id === ws.objectId);
  await enterBuild(page);
  await clickWorld(page, desk.position[0], 0.75, desk.position[2]);
  await expect(page.locator(`[data-selected-object="${desk.id}"]`)).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Juno sits here" })).toBeVisible();
  await page.getByRole("button", { name: "Unassign and delete" }).click();
  await expect(page.locator(`[data-selected-object="${desk.id}"]`)).toHaveCount(0);
  await expect.poll(async () => (await call(page, "/office")).body.agents.find((a: any) => a.id === juno.id).workstationId).toBeNull();
  await expect(page.locator('[data-problems="0"]')).toBeVisible({ timeout: 15_000 });
  await saved(page);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("toolbar", { name: "Build mode" })).toBeHidden({ timeout: 20_000 });
  const after = (await call(page, "/office")).body;
  expect(after.layout.data.objects.some((o: any) => o.id === desk.id)).toBe(false);
  expect(after.layout.data.workstations.some((w: any) => w.id === ws.id)).toBe(false);
});
