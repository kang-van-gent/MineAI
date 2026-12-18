import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Applies migrations to the dedicated test database before any integration test runs. */
export default function setup() {
  const root = resolve(import.meta.dirname, "..");
  const env: Record<string, string> = {};
  const p = resolve(root, ".env");
  if (existsSync(p)) for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m?.[1]) env[m[1]] = m[2] ?? "";
  }
  const url = process.env.TEST_DATABASE_URL ?? env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL not set (copy .env.example to .env)");
  if (!/_test(\?|$)/.test(url)) throw new Error("TEST_DATABASE_URL must point at a *_test database");
  execSync("pnpm exec prisma migrate deploy", { cwd: resolve(root, "packages/db"), env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
}
