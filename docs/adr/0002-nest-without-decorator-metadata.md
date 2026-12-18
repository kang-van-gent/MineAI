# ADR-0002: NestJS without emitted decorator metadata

Date: 2026-12-17 · Status: accepted

## Context
tsx/esbuild support legacy decorators but do not emit `design:paramtypes` metadata, which Nest normally uses for constructor injection and class-validator DTOs.

## Decision
- Every constructor dependency uses an explicit `@Inject(TOKEN)` (`DB`, `REDIS`, `Reflector`).
- Request validation uses the zod schemas from `@aicos/contracts` (`parse()` helper → 400 `INVALID_INPUT`), the same schemas the engine uses. No class-validator.
- Socket.IO is attached directly to Nest's HTTP server (`apps/api/src/realtime.ts`) instead of `@nestjs/websockets`.

## Consequences
One validation source for API and engine. A missing `@Inject` fails loudly at startup (covered by API tests).
