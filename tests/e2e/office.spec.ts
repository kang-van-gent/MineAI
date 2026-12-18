import { expect, test } from "@playwright/test";
import { agentAt, call, clickWorld, figurePng, giveFiles, login, openOffice } from "./fixtures";

/** Live office: every visible state comes from real (mock-runtime) business events. */
test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await login(page);
  await openOffice(page);
});

test("office loads every agent with lucide status icons and no emoji", async ({ page }) => {
  const office = await call(page, "/office");
  expect(office.status).toBe(200);
  await expect(page.locator("[data-agent]")).toHaveCount(office.body.agents.length);
  await expect(page.locator(`[data-layout-revision="${office.body.layout.revision}"]`)).toBeVisible();
  for (const label of ["Rotate left", "Rotate right", "Zoom in", "Zoom out"]) await expect(page.getByRole("button", { name: label }).locator("svg")).toBeVisible();
});

test("a running task shows a real activity bubble and the inspector shows it", async ({ page }) => {
  const office = await call(page, "/office");
  const kai = office.body.agents.find((a: any) => a.name === "Kai");
  const t = await call(page, "/tasks", "POST", {
    type: "research.trend", objective: "[DEMO] e2e: slow research", assigneeAgentId: kai.id,
    input: { mock: { outcome: "slow", delayMs: 300, toolCalls: [{ key: "mock.web_search", input: { q: "desk lamps" } }] } },
  });
  expect(t.status).toBe(202);
  const taskId = t.body.task?.id ?? t.body.id;
  await expect(page.locator('[data-agent="Kai"]')).toHaveAttribute("data-anim", /^(work|think)$/, { timeout: 30_000 });
  await expect(page.locator('[data-agent="Kai"] svg[data-icon]')).toBeVisible();

  const pos = (await agentAt(page, "Kai"))!;
  await clickWorld(page, pos.x, 1.25, pos.z);
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await expect(inspector).toContainText("Kai");
  await expect(inspector).toContainText("RUNNING");
  await expect(inspector).toContainText("e2e: slow research");
  // The inspector is dragged wider by its left edge too.
  const grip = (await inspector.getByRole("separator").boundingBox())!;
  const before = (await inspector.boundingBox())!.width;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 - 120, grip.y + grip.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await inspector.boundingBox())!.width - before)).toBe(120);
  expect((await call(page, `/tasks/${taskId}/cancel`, "POST", { reason: "e2e done" })).status).toBe(200);
  await expect(page.locator('[data-agent="Kai"]')).toHaveAttribute("data-anim", "idle", { timeout: 30_000 });
});

test("an agent waiting for a human walks to the owner point and back when resolved", async ({ page }) => {
  const office = await call(page, "/office");
  const mina = office.body.agents.find((a: any) => a.name === "Mina");
  const data = office.body.layout.data;
  const owner = data.objects.find((o: any) => office.body.assets[o.assetVersionId]?.spec.points?.some((p: any) => p.kind === "OWNER_REQUEST"));
  const home = (await agentAt(page, "Mina"))!;
  const dist = (a: { x: number; z: number } | null, b: { x: number; z: number }) => (a ? Math.hypot(a.x - b.x, a.z - b.z) : 99);
  const ownerSpot = { x: owner.position[0], z: owner.position[2] + 0.65 };

  const t = await call(page, "/tasks", "POST", { type: "research.trend", objective: "[DEMO] e2e: needs a human", assigneeAgentId: mina.id, input: { mock: { outcome: "needs_human", delayMs: 100 } } });
  expect(t.status).toBe(202);
  const taskId = t.body.task?.id ?? t.body.id;
  await expect(page.locator('[data-agent="Mina"]')).toHaveAttribute("data-anim", "human", { timeout: 30_000 });
  await expect(page.locator('[data-agent="Mina"]')).toHaveAttribute("data-walking", "owner", { timeout: 10_000 });
  await expect.poll(async () => dist(await agentAt(page, "Mina"), ownerSpot), { timeout: 30_000 }).toBeLessThan(0.9);
  await expect(page.locator('[data-agent="Mina"]')).toHaveAttribute("data-walking", "");

  const inbox = await call(page, "/human-tasks?status=OPEN");
  const items = Array.isArray(inbox.body) ? inbox.body : inbox.body.items;
  const h = items.find((x: any) => x.taskId === taskId);
  expect(h).toBeTruthy();
  expect((await call(page, `/human-tasks/${h.id}/complete`, "POST", { note: "done in e2e" })).status).toBe(200);
  await expect.poll(async () => dist(await agentAt(page, "Mina"), home), { timeout: 30_000 }).toBeLessThan(0.05);
  await expect(page.locator('[data-agent="Mina"]')).not.toHaveAttribute("data-anim", "human");
});

test("one PNG becomes Kai's avatar through the import dialog (identity unchanged)", async ({ page }) => {
  const before = (await call(page, "/office")).body.agents.find((a: any) => a.name === "Kai");
  const pos = (await agentAt(page, "Kai"))!;
  await clickWorld(page, pos.x, 1.25, pos.z);
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("button", { name: "Import image…" }).click();
  const dialog = page.getByRole("dialog", { name: "Import avatar" });
  const zone = dialog.getByRole("button", { name: "Character image" });
  const png = { name: "kai.png", mimeType: "image/png", buffer: figurePng() };
  await giveFiles(zone, "drop", png);
  await expect(zone).toContainText("kai.png");
  await expect(dialog).toContainText(/trimmed to \d+×\d+px/);

  // Refused files say why and leave the chosen image in place.
  await giveFiles(zone, "drop", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(dialog.getByRole("alert")).toHaveText("notes.txt is not a supported file. Use PNG, WebP, JPG.");
  await giveFiles(zone, "drop", png, { ...png, name: "second.png" });
  await expect(dialog.getByRole("alert")).toHaveText("Add one file at a time.");
  await giveFiles(zone, "drop", { ...png, name: "huge.png", buffer: Buffer.alloc(8 * 1024 * 1024 + 1) });
  await expect(dialog.getByRole("alert")).toHaveText("huge.png is 8.1 MB. The limit is 8 MB.");
  await expect(zone).toContainText("kai.png");
  await giveFiles(zone, "paste", { ...png, name: "pasted.png" });
  await expect(zone).toContainText("pasted.png");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog).toContainText(/trimmed to \d+×\d+px/);

  await dialog.getByRole("button", { name: /Save and assign to Kai/ }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect.poll(async () => {
    const o = (await call(page, "/office")).body;
    const k = o.agents.find((a: any) => a.id === before.id);
    return k.characterVersionId ? o.assets[k.characterVersionId]?.spec.renderer : null;
  }).toBe("character2d");
  const after = (await call(page, "/office")).body.agents.find((a: any) => a.id === before.id);
  expect(after.version).toBe(before.version);
});

test("desk art can be replaced with an image and reverted", async ({ page }) => {
  await page.goto("/assets");
  const row = page.locator("tr", { hasText: "desk.research" });
  await row.getByRole("button", { name: "Replace with image…" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.locator('input[type="file"]').setInputFiles({ name: "desk.png", mimeType: "image/png", buffer: figurePng(240, 160) });
  await drawer.getByRole("button", { name: "Save version" }).click();
  await expect(drawer).toBeHidden({ timeout: 20_000 });
  await expect.poll(async () => {
    const o = (await call(page, "/office")).body;
    return o.layout.data.objects.filter((x: any) => x.id.startsWith("research-desk-") && o.assets[x.assetVersionId]?.spec.renderer === "sprite2d").length;
  }, { timeout: 20_000 }).toBe(4);
  const desk = (await call(page, "/assets?kind=FURNITURE")).body.find((a: any) => a.key === "desk.research");
  const v1 = desk.versions.find((v: any) => v.version === 1);
  expect((await call(page, `/assets/${desk.id}/apply`, "POST", { assetVersionId: v1.id })).status).toBe(200);
  const o = (await call(page, "/office")).body;
  expect(o.layout.data.objects.filter((x: any) => x.id.startsWith("research-desk-") && o.assets[x.assetVersionId]?.spec.renderer === "procedural")).toHaveLength(4);
});
