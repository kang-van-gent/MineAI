import { expect, test, type Page } from "@playwright/test";
import { call, login, openOffice } from "./fixtures";

/** Language and theme: both are remembered in cookies, so the server already renders them after a reload. */
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const LIGHT = "rgb(246, 235, 213)";
const DARK = "rgb(28, 22, 27)";

test("the sign-in page switches to Thai and explains a wrong password in Thai", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.getByRole("button", { name: "ไทย" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "th");
  await page.fill('input[type="email"]', "nobody@demo.local");
  await page.fill('input[type="password"]', "not-the-password");
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("อีเมลหรือรหัสผ่านไม่ถูกต้อง");
});

test("Thai and dark stay on after a reload and on every page", async ({ page }) => {
  await login(page);
  await openOffice(page);
  await page.getByRole("button", { name: "ไทย" }).click();
  await page.getByRole("button", { name: "มืด" }).click();
  await expect.poll(() => background(page)).toBe(DARK);

  const html = await (await page.request.get("/")).text();
  expect(html).toMatch(/<html[^>]*lang="th"/);
  expect(html).toMatch(/<html[^>]*data-theme="dark"/);

  await page.reload();
  await openOffice(page);
  await expect(page.getByRole("button", { name: "จัดผัง" })).toBeVisible();
  expect(await background(page)).toBe(DARK);

  for (const [path, heading] of [
    ["/overview", "ความเคลื่อนไหว"], ["/employees", "พนักงาน"], ["/organization", "ผังองค์กร (สายการรายงาน)"], ["/operations", "งาน"], ["/inbox", "กล่องงานที่ต้องใช้คน"],
    ["/finance", "งบประมาณ (เพดานที่เจ้าของอนุมัติ)"], ["/characters", "สตูดิโอตัวละคร"], ["/assets", "สตูดิโอของตกแต่ง"], ["/infrastructure", "โปรไฟล์รันไทม์"], ["/settings", "หยุดฉุกเฉิน"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  // Display only: the API still returns the original names and codes.
  const agents = await call<{ role: string; status: string }[]>(page, "/agents");
  expect(agents.body.map((a) => a.role)).toContain("Market Researcher");

  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "Emergency stop" })).toBeVisible();
});

test("the default theme follows the device and an explicit choice overrides it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/login");
  expect(await background(page)).toBe(DARK);
  await page.emulateMedia({ colorScheme: "light" });
  expect(await background(page)).toBe(LIGHT);
  await page.getByRole("button", { name: "Dark" }).click();
  expect(await background(page)).toBe(DARK);
  await page.getByRole("button", { name: "Same as device" }).click();
  expect(await background(page)).toBe(LIGHT);
});

test.describe("a Thai browser", () => {
  test.use({ locale: "th-TH" });
  test("starts in Thai without choosing", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "เข้าสู่ระบบ" })).toBeVisible();
  });
});
