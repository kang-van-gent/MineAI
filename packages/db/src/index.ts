import { Prisma, PrismaClient } from "@prisma/client";

export { Prisma, PrismaClient };
export type * from "@prisma/client";

/** Transaction client type used by domain commands. */
export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient;

let client: PrismaClient | undefined;

export function getPrisma(): PrismaClient {
  if (!client) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    client = new PrismaClient({ log: process.env.PRISMA_LOG ? ["query", "warn", "error"] : process.env.VITEST ? [] : ["warn", "error"] });
  }
  return client;
}

export async function disconnectPrisma(): Promise<void> {
  if (client) await client.$disconnect();
  client = undefined;
}

export function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}
