import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// Minimal .env loader for tests; never overrides already-set variables.
const envPath = resolve(import.meta.dirname, "..", ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && m[1] && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
// Integration tests always run against the dedicated test database.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.RUNTIME_MODE = "mock";
process.env.PAID_RUNTIME_ENABLED = "false";
process.env.EXTERNAL_PUBLISH_ENABLED = "false";
// Retries without backoff in tests (production default is exponential from 2s).
process.env.AICOS_RETRY_BASE_MS = "0";
