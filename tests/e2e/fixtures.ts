import { crc32, deflateSync } from "node:zlib";
import { expect, type Locator, type Page } from "@playwright/test";

export const OWNER = { email: process.env.SEED_OWNER_EMAIL ?? "owner@demo.local", password: process.env.SEED_OWNER_PASSWORD ?? "demo-owner-password" };

export async function login(page: Page) {
  await page.goto("/login");
  await page.fill('input[type="email"]', OWNER.email);
  await page.fill('input[type="password"]', OWNER.password);
  await page.click("form button");
  await page.waitForFunction(() => !location.pathname.startsWith("/login"), null, { timeout: 60_000 });
}

/** Opens the live office and waits until the scene and its probe are up and the camera has settled. */
export async function openOffice(page: Page) {
  if (new URL(page.url()).pathname !== "/") await page.goto("/");
  await page.waitForSelector("canvas", { timeout: 90_000 });
  await page.waitForFunction(() => !!(window as any).__office, null, { timeout: 60_000 });
  await expect(page.locator("[data-agent]").first()).toBeAttached();
  await page.waitForTimeout(2500);
}

/** Same-origin API call from the page (session cookie + CSRF header), scoped to the current company. */
export async function call<T = any>(page: Page, path: string, method = "GET", body?: unknown): Promise<{ status: number; body: T }> {
  return page.evaluate(async ({ path, method, body }) => {
    const csrf = decodeURIComponent(document.cookie.split("; ").find((c) => c.startsWith("aicos_csrf="))?.split("=")[1] ?? "");
    const me = await (await fetch("/v1/auth/me")).json();
    const companyId = localStorage.getItem("aicos.companyId")?.replace(/"/g, "") || me.memberships[0].companyId;
    const r = await fetch(`/v1/companies/${companyId}${path}`, { method, headers: { "content-type": "application/json", "x-csrf-token": csrf }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  }, { path, method, body });
}

export const project = (page: Page, x: number, y: number, z: number) =>
  page.evaluate(([x, y, z]) => (window as any).__office.project(x, y, z) as { x: number; y: number }, [x, y, z] as const);

export const agentAt = (page: Page, name: string) =>
  page.evaluate((n) => (window as any).__office.agent(n) as { x: number; z: number } | null, name);

export async function clickWorld(page: Page, x: number, y: number, z: number, opts: { shift?: boolean } = {}) {
  const p = await project(page, x, y, z);
  if (opts.shift) await page.keyboard.down("Shift");
  await page.mouse.click(p.x, p.y);
  if (opts.shift) await page.keyboard.up("Shift");
}

type TestFile = { name: string; mimeType: string; buffer: Buffer };

/** Real drag events (or a paste) carrying files, as a browser sends them to the drop area. */
export async function giveFiles(zone: Locator, how: "drop" | "paste", ...files: TestFile[]) {
  await zone.evaluate(async (el, { how, files }) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.mimeType }));
    if (how === "paste") el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    else for (const type of ["dragenter", "dragover", "drop"]) {
      el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
      // Browsers send each drag event as its own task; in one task the drop would overtake the async dragenter handling.
      await new Promise((next) => setTimeout(next));
    }
  }, { how, files: files.map((f) => ({ name: f.name, mimeType: f.mimeType, data: f.buffer.toString("base64") })) });
}

// ---------------------------------------------------------------- generated test art (original, no third-party files)

const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
};

/** RGBA PNG: transparent background with an opaque rounded "figure" (head + body), for imports. */
export function figurePng(w = 160, h = 240): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 4);
    for (let x = 0; x < w; x++) {
      const head = (x - w / 2) ** 2 + (y - h * 0.28) ** 2 < (w * 0.28) ** 2;
      const body = y > h * 0.45 && y < h * 0.95 && Math.abs(x - w / 2) < w * (0.18 + (y - h * 0.45) / h * 0.3);
      if (head || body) row.set(head ? [240, 200, 170, 255] : [72, 127, 118, 255], 1 + x * 4);
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Self-contained binary glTF: a 0.6 m crate with normals (12 triangles). */
export function crateGlb(): Buffer {
  const s = 0.3, hgt = 0.6;
  const faces: [number[], number[]][] = [
    [[1, 0, 0], [s, 0, -s, s, hgt, -s, s, hgt, s, s, 0, s]],
    [[-1, 0, 0], [-s, 0, s, -s, hgt, s, -s, hgt, -s, -s, 0, -s]],
    [[0, 1, 0], [-s, hgt, -s, -s, hgt, s, s, hgt, s, s, hgt, -s]],
    [[0, -1, 0], [-s, 0, s, -s, 0, -s, s, 0, -s, s, 0, s]],
    [[0, 0, 1], [-s, 0, s, s, 0, s, s, hgt, s, -s, hgt, s]],
    [[0, 0, -1], [s, 0, -s, -s, 0, -s, -s, hgt, -s, s, hgt, -s]],
  ];
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  faces.forEach(([n, q], f) => {
    for (let i = 0; i < 4; i++) { pos.push(q[i * 3]!, q[i * 3 + 1]!, q[i * 3 + 2]!); nrm.push(...n); }
    const b = f * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const P = Buffer.from(new Float32Array(pos).buffer), N = Buffer.from(new Float32Array(nrm).buffer), I = Buffer.from(new Uint16Array(idx).buffer);
  const bin = Buffer.concat([P, N, I, Buffer.alloc((4 - ((P.length + N.length + I.length) % 4)) % 4)]);
  const gltf = {
    asset: { version: "2.0", generator: "aicos e2e" },
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: P.length, target: 34962 },
      { buffer: 0, byteOffset: P.length, byteLength: N.length, target: 34962 },
      { buffer: 0, byteOffset: P.length + N.length, byteLength: I.length, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: "VEC3", min: [-s, 0, -s], max: [s, hgt, s] },
      { bufferView: 1, componentType: 5126, count: 24, type: "VEC3" },
      { bufferView: 2, componentType: 5123, count: 36, type: "SCALAR" },
    ],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.74, 0.45, 0.42, 1], metallicFactor: 0, roughnessFactor: 1 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  let json = Buffer.from(JSON.stringify(gltf));
  if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - (json.length % 4), 0x20)]);
  const head = Buffer.alloc(12);
  head.write("glTF", 0, "ascii"); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.write("JSON", 4, "ascii");
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.write("BIN\0", 4, "ascii");
  return Buffer.concat([head, jh, json, bh, bin]);
}
