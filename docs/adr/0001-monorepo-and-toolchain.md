# ADR-0001: Monorepo and toolchain versions

Date: 2026-12-17 · Status: accepted

## Context
Spec §4.1 names Next.js, NestJS, Prisma, BullMQ, pnpm. On 2026-12-17 the newest majors on npm were Prisma 8 (release candidate), Prisma Client 7, NestJS 12, TypeScript 7, Vitest 5, Zod 4, pnpm 12.

## Decision
Pin the previous stable lines, which the implementation was verified against: pnpm 10.34, TypeScript 5.9, Prisma 6.19, NestJS 11.2, Next.js 15.5, React 19.1, Vitest 3.2, Zod 3.25, BullMQ 5.81, ioredis 5.11, Socket.IO 4.8, Tailwind 4.3. Versions are pinned in package.json and the lockfile.

Workspace packages export TypeScript source (`exports: ./src/index.ts`). API and worker run with `tsx` (`node --import tsx`); Next.js transpiles `@aicos/contracts`. There is no separate compile step for Milestone A; `pnpm typecheck` runs `tsc --noEmit` per package.

Added packages not in the spec's suggested tree: `packages/db` (Prisma schema, shared by api/worker) and `packages/engine` (transactional commands shared by api/worker so both enforce identical rules). `packages/tools` is folded into `engine/tools-registry.ts` until real tools exist.

## Consequences
- Upgrading to the newer majors is a separate, tested change (Prisma 7+ changes client generation; TS 7 is the native compiler).
- Production images run through tsx. Bundling (tsup/esbuild) should be added before production deployment.
