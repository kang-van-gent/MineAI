// Disposable end-to-end stack for Playwright: its own database (*_e2e), Redis DB index 1, its own
// file store and ports (api 4100, web 3100). It resets and seeds that database on every start and
// refuses anything that is not an *_e2e database. Mock runtime only: no cost, no publishing.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const fileEnv = {};
const envPath = resolve(root, ".env");
if (existsSync(envPath)) for (const line of readFileSync(envPath, "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) fileEnv[m[1]] = m[2];
}

const DB = process.env.E2E_DATABASE_URL ?? "postgresql://aicos@127.0.0.1:54329/aicos_e2e";
const REDIS = process.env.E2E_REDIS_URL ?? "redis://127.0.0.1:63799/1";
const API_PORT = process.env.E2E_API_PORT ?? "4100";
const WEB_PORT = process.env.E2E_WEB_PORT ?? "3100";
if (!/_e2e(\?|$)/.test(DB)) throw new Error(`E2E_DATABASE_URL must point at a disposable *_e2e database, got ${DB.replace(/\/\/.*@/, "//***@")}`);
if (!/\/[1-9]\d*$/.test(REDIS)) throw new Error("E2E_REDIS_URL must select a non-default Redis DB index (e.g. redis://host:port/1)");

const env = {
  ...process.env,
  DATABASE_URL: DB,
  REDIS_URL: REDIS,
  API_PORT,
  WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
  API_INTERNAL_URL: `http://127.0.0.1:${API_PORT}`,
  NEXT_PUBLIC_SOCKET_URL: `http://localhost:${API_PORT}`,
  FILE_STORAGE_DIR: resolve(root, ".data/e2e-files"),
  SESSION_SECRET: process.env.SESSION_SECRET ?? fileEnv.SESSION_SECRET ?? "e2e-only-not-a-secret-0123456789abcdef0123456789",
  SEED_OWNER_EMAIL: process.env.SEED_OWNER_EMAIL ?? "owner@demo.local",
  SEED_OWNER_PASSWORD: process.env.SEED_OWNER_PASSWORD ?? "demo-owner-password",
  RUNTIME_MODE: "mock",
  PAID_RUNTIME_ENABLED: "false",
  EXTERNAL_PUBLISH_ENABLED: "false",
  NEXT_TELEMETRY_DISABLED: "1",
  // Enables the read-only scene probe (window.__office) used to aim clicks.
  NEXT_PUBLIC_E2E: "1",
  // Separate build folder: never clobbers apps/web/.next (production build).
  NEXT_DIST_DIR: ".next/e2e",
};

/** FLUSHDB on the e2e Redis DB only (raw RESP; no client dependency). */
async function flushRedis(url) {
  const u = new URL(url);
  const index = u.pathname.slice(1);
  await new Promise((ok, fail) => {
    const s = net.connect(Number(u.port || 6379), u.hostname, () => s.write(`SELECT ${index}\r\nFLUSHDB\r\n`));
    let buf = "";
    s.on("data", (d) => { buf += d; if ((buf.match(/\r\n/g) ?? []).length >= 2) { s.end(); buf.includes("-ERR") ? fail(new Error(buf)) : ok(); } });
    s.on("error", fail);
  });
}

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd: resolve(root, cwd), env, stdio: "inherit" });
run("pnpm", ["exec", "prisma", "migrate", "deploy"], "packages/db");
await flushRedis(REDIS);
run("node", ["--import", "tsx", "src/seed.ts", "--reset"], "packages/engine");

const children = [];
function start(name, cmd, args, cwd) {
  const p = spawn(cmd, args, { cwd: resolve(root, cwd), env, stdio: ["ignore", "pipe", "pipe"] });
  const tag = (d) => process.stdout.write(String(d).split("\n").filter(Boolean).map((l) => `[${name}] ${l}\n`).join(""));
  p.stdout.on("data", tag);
  p.stderr.on("data", tag);
  p.on("exit", (code) => { if (!stopping) { console.error(`[${name}] exited with ${code}`); stop(1); } });
  children.push(p);
}
let stopping = false;
function stop(code = 0) {
  stopping = true;
  for (const c of children) c.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());

start("api", "node", ["--import", "tsx", "src/main.ts"], "apps/api");
start("worker", "node", ["--import", "tsx", "src/main.ts"], "apps/worker");
start("web", "pnpm", ["exec", "next", "dev", "-p", WEB_PORT], "apps/web");
