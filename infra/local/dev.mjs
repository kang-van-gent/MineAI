// `pnpm dev`: runs api, worker and web with the root .env, and applies .env again every time it is saved.
// Values in .env win over the shell's, so what is in the file is what runs. Development only.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, watchFile } from "node:fs";
import net from "node:net";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

const root = resolve(import.meta.dirname, "../..");
const envPath = resolve(root, process.env.AICOS_ENV_FILE ?? ".env");
const say = (m) => console.log(`[dev] ${m}`);
if (!existsSync(envPath)) {
  console.error(`[dev] ${envPath} is missing. Create it with: cp .env.example .env`);
  process.exit(1);
}

const readEnv = () => parseEnv(readFileSync(envPath, "utf8"));
let file = readEnv();

/** The api's port and the web address are each set once in .env; everything that needs them follows. */
function settings() {
  const apiPort = Number(file.API_PORT || 4000);
  const origin = new URL(file.WEB_ORIGIN || "http://localhost:3000");
  const webPort = Number(origin.port || 80);
  return {
    apiPort, webPort, origin: origin.origin,
    env: {
      ...process.env, ...file,
      API_PORT: String(apiPort), WEB_ORIGIN: origin.origin, API_INTERNAL_URL: `http://127.0.0.1:${apiPort}`,
      NEXT_PUBLIC_SOCKET_URL: file.NEXT_PUBLIC_SOCKET_URL || `http://${origin.hostname}:${apiPort}`,
    },
  };
}

const answers = (host, port) => new Promise((done) => {
  const s = net.connect({ host, port, timeout: 1000 });
  const end = (ok) => { s.destroy(); done(ok); };
  s.on("connect", () => end(true)).on("error", () => end(false)).on("timeout", () => end(false));
});
// Two programs can share a port on macOS (one on IPv4, one on IPv6), so ask both instead of trying to listen.
const inUse = async (port) => (await Promise.all([answers("127.0.0.1", port), answers("::1", port)])).some(Boolean);
const reachable = (url, port) => { const u = new URL(url); return answers(u.hostname, Number(u.port || port)); };

async function blockers(s) {
  const out = [];
  if (!file.DATABASE_URL) out.push("DATABASE_URL is missing in .env.");
  else if (!(await reachable(file.DATABASE_URL, 5432))) out.push("The database is not running. In another terminal: pnpm services:up");
  if (!(await reachable(file.REDIS_URL || "redis://127.0.0.1:63799", 6379))) out.push("Redis is not running. In another terminal: pnpm services:up");
  if (s.webPort === s.apiPort) out.push("WEB_ORIGIN and API_PORT use the same port.");
  if (await inUse(s.webPort)) out.push(`Port ${s.webPort} is used by another program. Stop it, or change the port of WEB_ORIGIN in .env (for example http://localhost:${s.webPort + 10}).`);
  if (await inUse(s.apiPort)) out.push(`Port ${s.apiPort} is used by another program. Stop it, or change API_PORT in .env (for example ${s.apiPort + 10}).`);
  return out;
}

let children = [];
function start(name, cwd, args, env) {
  // Own process group, so a restart also ends what the program itself started.
  const p = spawn(process.execPath, args, { cwd: resolve(root, cwd), env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const tag = (out) => {
    let rest = "";
    return (d) => { const lines = (rest + d).split("\n"); rest = lines.pop(); for (const l of lines) out.write(`[${name}] ${l}\n`); };
  };
  p.stdout.setEncoding("utf8").on("data", tag(process.stdout));
  p.stderr.setEncoding("utf8").on("data", tag(process.stderr));
  p.on("error", (e) => console.error(`[${name}] ${e.message}`));
  const child = { p, name, exited: new Promise((r) => p.on("close", r)) };
  children.push(child);
  p.on("exit", (code) => { if (children.includes(child)) say(`${name} stopped (code ${code}). Save .env to start everything again.`); });
}

const signal = (c, sig) => { try { process.kill(-c.p.pid, sig); } catch { /* already gone */ } };
async function stopAll() {
  const old = children;
  children = [];
  await Promise.all(old.map(async (c) => {
    signal(c, "SIGTERM");
    const force = setTimeout(() => signal(c, "SIGKILL"), 8000);
    await c.exited;
    clearTimeout(force);
  }));
}

const syncLogin = (env) => new Promise((done) => {
  spawn(process.execPath, ["--import", "tsx", "src/sync-owner.ts"], { cwd: resolve(root, "packages/engine"), env, stdio: "inherit" }).on("close", done).on("error", done);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let generation = 0; // a newer save makes an older, still waiting start give up
let queue = Promise.resolve();

function launch() {
  const mine = ++generation;
  queue = queue.then(async () => {
    if (mine !== generation) return;
    await stopAll();
    let shown = "";
    for (;;) {
      let s, problems;
      try { s = settings(); problems = await blockers(s); } catch (e) { problems = [`Check the addresses in .env: ${e.message}`]; }
      if (mine !== generation) return;
      if (!problems.length) {
        await syncLogin(s.env);
        if (mine !== generation) return;
        start("api", "apps/api", ["--import", "tsx", "--watch", "src/main.ts"], s.env);
        start("worker", "apps/worker", ["--import", "tsx", "--watch", "src/main.ts"], s.env);
        start("web", "apps/web", ["node_modules/next/dist/bin/next", "dev", "-p", String(s.webPort)], s.env);
        say(`Open ${s.origin}`);
        return;
      }
      const text = problems.map((p) => `[dev]   - ${p}`).join("\n");
      if (text !== shown) console.log(`[dev] Waiting; starts by itself when this is solved:\n${text}`);
      shown = text;
      await sleep(1500);
    }
  }).catch((e) => console.error("[dev]", e));
}

watchFile(envPath, { interval: 500 }, () => {
  if (!existsSync(envPath)) return; // some editors remove the file for a moment while saving
  const next = readEnv();
  const changed = [...new Set([...Object.keys(file), ...Object.keys(next)])].filter((k) => file[k] !== next[k]);
  const idle = children.length > 0 && children.every((c) => c.p.exitCode === null);
  if (!changed.length && idle) return;
  file = next;
  say(changed.length ? `.env changed: ${changed.join(", ")}` : ".env saved"); // names only, never values
  if (idle && changed.every((k) => k.startsWith("SEED_OWNER_"))) queue = queue.then(() => syncLogin(settings().env));
  else launch();
});

let leaving = false;
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, async () => {
  if (leaving) return;
  leaving = true;
  generation++;
  await stopAll();
  process.exit(0);
});

say(`Using ${envPath}`);
launch();
