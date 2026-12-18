import { expect, test, type Locator, type Page } from "@playwright/test";
import { call, login } from "./fixtures";

/** Side menu, the right-hand drawer every form opens in, and the response toasts. */
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ page }) => { await login(page); });

const widthOf = async (l: Locator) => (await l.boundingBox())!.width;
const toastWith = (page: Page, text: string) => page.locator("[data-toast]", { hasText: text });

test("the side menu has sections and collapses to icons, also after a reload", async ({ page }) => {
  await page.goto("/overview");
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const s of ["Workspace", "Team", "Work", "Studio", "System"]) await expect(nav.getByRole("heading", { name: s, exact: true })).toBeVisible();
  await nav.getByRole("button", { name: "Collapse menu" }).click();
  await expect.poll(() => widthOf(nav)).toBe(64);
  await page.reload();
  await expect(nav.getByRole("button", { name: "Expand menu" })).toBeVisible();
  expect(await widthOf(nav)).toBe(64);
  expect((await nav.innerText()).trim()).toBe("");
  await page.screenshot({ path: "test-results/menu-collapsed.png" });

  // Every entry still has a name, an icon and works.
  await expect(nav.getByRole("link")).toHaveCount(11);
  await expect(nav.getByRole("link", { name: "Employees" }).locator("svg")).toBeVisible();
  await nav.getByRole("link", { name: "Employees" }).click();
  await expect(page).toHaveURL(/\/employees$/);
  await nav.getByRole("button", { name: "Expand menu" }).click();
  await expect(nav.getByText("Human Inbox")).toBeVisible();
  await expect.poll(() => widthOf(nav)).toBe(224);
});

test("a drawer opens on the right, drags wider, remembers it and guards typed text", async ({ page }) => {
  await page.goto("/organization");
  const opener = page.getByRole("button", { name: "Add department" });
  await opener.click();
  const drawer = page.getByRole("dialog", { name: "Add department" });
  await expect(drawer.getByLabel("Name")).toBeFocused();
  await expect.poll(async () => { const b = (await drawer.boundingBox())!; return [Math.round(b.x + b.width), b.width]; }).toEqual([1440, 480]);

  const grip = (await drawer.getByRole("separator").boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, 400);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 - 300, 400, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => widthOf(drawer)).toBe(780);
  await drawer.getByRole("separator").press("ArrowRight");
  await expect.poll(() => widthOf(drawer)).toBe(740);

  // Nothing typed yet: Escape closes at once and focus returns to the button.
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(opener).toBeFocused();
  await opener.click();
  await expect.poll(() => widthOf(drawer)).toBe(740);

  await drawer.getByLabel("Name").fill("Support");
  await page.keyboard.press("Escape");
  await expect(drawer.getByText("Close without saving?")).toBeVisible();
  await drawer.getByRole("button", { name: "Keep editing" }).click();
  await expect(drawer.getByRole("button", { name: "Add", exact: true })).toBeVisible();
  await expect(drawer.getByLabel("Name")).toHaveValue("Support");

  // Tab stays inside the drawer.
  for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
  expect(await drawer.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  await page.screenshot({ path: "test-results/drawer-wide.png" });

  // Discarding closes it, and nothing along the way saved the form.
  await page.keyboard.press("Escape");
  await drawer.getByRole("button", { name: "Discard changes" }).click();
  await expect(drawer).toBeHidden();
  expect((await call(page, "/departments")).body.map((d: any) => d.name)).not.toContain("Support");
});

test("create and edit answer with a toast whose ring counts down, errors included", async ({ page }) => {
  await page.goto("/organization");
  await page.getByRole("button", { name: "Add department" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("E2E Support");
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  const added = toastWith(page, "Added E2E Support");
  await expect(added).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();

  // Top centre, and pointing at it pauses the ring.
  await added.hover();
  const offset = () => added.locator("[data-toast-ring]").evaluate((c) => parseFloat(getComputedStyle(c).strokeDashoffset));
  const box = (await added.boundingBox())!;
  expect(box.y).toBeLessThan(40);
  expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(2);
  const at = await offset();
  expect(at).toBeGreaterThan(0);
  await page.screenshot({ path: "test-results/toast.png" });
  await page.waitForTimeout(300); // paused: the ring must not move in this time
  expect(await offset()).toBe(at);
  await page.mouse.move(700, 600);
  await expect(added).toHaveCount(0, { timeout: 8000 });

  await page.getByRole("button", { name: "Edit E2E Support" }).click();
  const drawer = page.getByRole("dialog", { name: "Edit E2E Support" });
  await drawer.getByLabel("Name").fill("E2E Care");
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(toastWith(page, "Saved E2E Care")).toBeVisible();
  await expect(page.getByRole("cell", { name: "E2E Care", exact: true })).toBeVisible();
  expect((await call(page, "/departments")).body.map((d: any) => d.name)).toContain("E2E Care");

  await page.goto("/finance");
  await page.getByRole("button", { name: "Approve a budget" }).click();
  const budget = page.getByRole("dialog", { name: "Approve a company budget" });
  await budget.getByLabel("Cap (THB)").fill("abc");
  await budget.getByRole("button", { name: "Approve cap" }).click();
  await expect(page.locator('[data-toast="error"]')).toContainText("Cap must be a THB amount");
  await expect(budget.locator("[data-drawer-error]")).toBeVisible();
  await expect(budget.getByLabel("From")).toHaveValue(/-01$/);
});

test("an employee is created, edited and archived in the drawer", async ({ page }) => {
  await page.goto("/employees");
  await page.getByRole("button", { name: "Create agent" }).click();
  let drawer = page.getByRole("dialog");
  await drawer.getByLabel("Name").fill("Tess");
  await drawer.getByLabel("Position / role").fill("Tester");
  await drawer.getByLabel("Prompt").fill("Check things.");
  await drawer.getByRole("button", { name: "Create draft" }).click();
  await expect(toastWith(page, "Created Tess as a draft")).toBeVisible();

  await page.getByRole("button", { name: "Edit Tess" }).click();
  drawer = page.getByRole("dialog", { name: "Edit Tess" });
  await expect(drawer.getByLabel("Prompt")).toHaveValue("Check things.");
  await drawer.getByLabel("Position / role").fill("Senior Tester");
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(toastWith(page, "Saved Tess")).toBeVisible();

  await page.getByRole("link", { name: "Tess", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Senior Tester" })).toBeVisible();
  await expect(page.getByText("Config v1")).toBeVisible(); // only the role changed, so no new config version
  await page.getByRole("button", { name: "Archive…" }).click();
  await page.getByRole("dialog", { name: "Archive Tess?" }).getByRole("button", { name: "Archive", exact: true }).click();
  await expect(toastWith(page, "Archived Tess")).toBeVisible();
  await expect(page.getByRole("button", { name: "Restore (as PAUSED)" })).toBeVisible();
});

test("a task is created and cancelled, and a human step completed, in the drawer", async ({ page }) => {
  await page.goto("/operations");
  await page.getByRole("button", { name: "Create task" }).click();
  let drawer = page.getByRole("dialog", { name: "Create task" });
  await drawer.getByLabel("Objective").fill("[DEMO] e2e: check the mailbox");
  await drawer.getByLabel("Type").fill("human.check");
  await drawer.getByRole("button", { name: "Create", exact: true }).click();
  await expect(toastWith(page, "Task created")).toBeVisible();

  await page.goto("/inbox");
  const card = page.locator("article", { hasText: "check the mailbox" });
  await card.getByRole("button", { name: "Mark as done…" }).click();
  drawer = page.getByRole("dialog", { name: "Mark as done" });
  await expect(drawer.getByRole("button", { name: /Mark performed/ })).toBeDisabled();
  await drawer.getByLabel("What did you do?").fill("Checked it.");
  await drawer.getByRole("button", { name: /Mark performed/ }).click();
  await expect(toastWith(page, "Marked as done")).toBeVisible();
  await expect(card).toHaveCount(0);

  const t = await call(page, "/tasks", "POST", { type: "human.check", objective: "[DEMO] e2e: to cancel" });
  await page.goto(`/operations/${t.body.task?.id ?? t.body.id}`);
  await page.getByRole("button", { name: "Cancel task…" }).click();
  await page.getByRole("dialog", { name: "Cancel this task?" }).getByRole("button", { name: "Cancel task", exact: true }).click();
  await expect(toastWith(page, "Task cancelled")).toBeVisible();
  await expect(page.getByTitle("CANCELLED").or(page.getByText("CANCELLED", { exact: true })).first()).toBeVisible();
});
