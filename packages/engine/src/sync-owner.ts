/** Run by `pnpm dev` on start and whenever SEED_OWNER_* changes in .env. Never prints the password. */
import { disconnectPrisma, getPrisma } from "@aicos/db";
import { syncOwnerLogin } from "./owner-login";

const email = process.env.SEED_OWNER_EMAIL;
const password = process.env.SEED_OWNER_PASSWORD;
if (email && password) {
  try {
    const r = await syncOwnerLogin(getPrisma(), { email, password });
    if (!r.found) console.log("No DEMO company yet: run `pnpm db:seed`.");
    else if (r.emailChanged || r.passwordChanged) console.log(`Sign-in updated from .env: ${r.email}${r.passwordChanged ? " (new password; sign in again)" : ""}`);
  } catch (e) {
    console.error(`Sign-in not updated: ${(e as Error).message}`);
    process.exitCode = 1;
  } finally {
    await disconnectPrisma();
  }
}
