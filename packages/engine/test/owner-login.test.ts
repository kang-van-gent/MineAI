import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { login, resetDatabase, resolveSession, syncOwnerLogin } from "../src";
import { db, fixture } from "./helpers";

const NEW = { email: "New.Owner@test.local", password: "new-pass-1" };
const url = process.env.DATABASE_URL;
beforeEach(() => resetDatabase(db));
afterEach(() => { process.env.DATABASE_URL = url; });

describe("owner login from .env", () => {
  it("moves the DEMO owner to the new email and password without a second company", async () => {
    const f = await fixture();
    const old = (await db.user.findUniqueOrThrow({ where: { id: f.userId } })).email;
    const session = await login(db, old, "pw-test-123");
    expect(await syncOwnerLogin(db, NEW)).toEqual({ found: true, email: "new.owner@test.local", emailChanged: true, passwordChanged: true });
    expect((await login(db, NEW.email, NEW.password)).userId).toBe(f.userId);
    await expect(login(db, old, "pw-test-123")).rejects.toThrow("invalid credentials");
    expect(await resolveSession(db, session.token)).toBeNull(); // a new password signs old sessions out
    expect(await db.company.count()).toBe(1);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "auth.owner_login_synced" } });
    expect(JSON.stringify(log)).not.toContain(NEW.password);
  });

  it("changes nothing, and keeps sessions, when .env already matches", async () => {
    await fixture();
    await syncOwnerLogin(db, NEW);
    const { token } = await login(db, NEW.email, NEW.password);
    expect(await syncOwnerLogin(db, NEW)).toMatchObject({ emailChanged: false, passwordChanged: false });
    expect(await resolveSession(db, token)).not.toBeNull();
  });

  it("reports an empty database, and refuses bad values and real databases", async () => {
    expect(await syncOwnerLogin(db, NEW)).toEqual({ found: false });
    await expect(syncOwnerLogin(db, { ...NEW, email: "not-an-email" })).rejects.toThrow("SEED_OWNER_EMAIL");
    process.env.DATABASE_URL = "postgresql://x@127.0.0.1:1/aicos_prod";
    await expect(syncOwnerLogin(db, NEW)).rejects.toThrow("refusing");
  });
});
