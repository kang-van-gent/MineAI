# ADR-0005: Local services without Docker; owner authentication

Date: 2026-12-17 · Status: accepted

## Local services
The development Mac had no Docker, and the system Postgres requires a password. `infra/local/services.sh` starts a project-local Postgres 16 (127.0.0.1:54329, trust auth, data in `./.data`) and Redis (127.0.0.1:63799). The Docker Compose file uses the same ports, so `.env` works with either. Trust auth is bound to loopback and is development-only.

## Authentication (spec §15)
Milestone A uses email + password (scrypt, N=16384) with server-side sessions (random 256-bit token, only its SHA-256 stored), HTTP-only `SameSite=Lax` cookie, `Secure` in production. CSRF uses a double-submit token: a readable `aicos_csrf` cookie echoed in the `x-csrf-token` header on every non-GET request. Company scope comes from membership on the server. Non-members get 404, viewers get 403 on mutations. Logins (success and failure) are audited.

## Not yet done
OIDC, login rate limiting/lockout, session rotation and secret-manager integration. Track them before any internet-exposed deployment.
