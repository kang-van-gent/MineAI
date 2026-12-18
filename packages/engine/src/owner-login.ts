import { LoginDto } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import { hashPassword, verifyPassword } from "./auth";
import { newCorrelationId } from "./context";
import { invalid } from "./errors";
import { assertDisposableDatabase } from "./reset";
import { audit } from "./tx";

export type OwnerLoginSync = { found: false } | { found: true; email: string; emailChanged: boolean; passwordChanged: boolean };

/**
 * Dev only: makes the DEMO company's owner sign in with SEED_OWNER_EMAIL / SEED_OWNER_PASSWORD, so editing
 * `.env` changes the login of the existing company instead of leaving the old one (or seeding a second
 * company). Refuses any database that is not *_dev, *_test or *_e2e.
 */
export async function syncOwnerLogin(db: Db, raw: { email: string; password: string }): Promise<OwnerLoginSync> {
  assertDisposableDatabase("change the owner login of");
  const dto = LoginDto.safeParse(raw);
  if (!dto.success) throw invalid("SEED_OWNER_EMAIL must be an email address and SEED_OWNER_PASSWORD must be 1 to 200 characters");
  const email = dto.data.email.toLowerCase();
  const company = await db.company.findFirst({ where: { isDemo: true }, orderBy: { createdAt: "asc" } });
  // An account that already has this email keeps it; otherwise the DEMO owner is renamed.
  const user = await db.user.findUnique({ where: { email } }) ?? (company && await db.user.findUnique({ where: { id: company.ownerId } }));
  if (!user) return { found: false };

  const emailChanged = user.email !== email;
  const passwordChanged = !user.passwordHash || !(await verifyPassword(dto.data.password, user.passwordHash));
  if (emailChanged || passwordChanged) {
    const passwordHash = passwordChanged ? await hashPassword(dto.data.password) : undefined;
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { email, passwordHash } });
      if (passwordChanged) await tx.session.deleteMany({ where: { userId: user.id } });
      await audit(tx, { companyId: null, actor: { type: "SYSTEM", id: "dev-env" }, correlationId: newCorrelationId() }, {
        action: "auth.owner_login_synced", targetType: "user", targetId: user.id, diff: { emailChanged, loginChanged: passwordChanged },
      });
    });
  }
  return { found: true, email, emailChanged, passwordChanged };
}
