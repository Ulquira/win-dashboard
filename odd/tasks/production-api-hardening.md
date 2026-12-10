# Production API Hardening

Objective: restore the production API and secure frontend-to-backend access.
Branch: main
Delivery: ask-on-risk
Test runner: npm test; npm run build; npm audit --omit=dev

## Specs

S1. The backend must fail fast when required production configuration is missing instead of using a known fallback JWT secret.
S2. The deployment must validate `/api/health` after publishing and fail when the API is unavailable.
S3. Mobile mutation endpoints must require a valid JWT and enforce technician identity/order ownership.
S4. CORS must allow only explicitly configured origins, with local development origins allowed only outside production.
S5. Legacy two-segment JWTs must no longer be accepted.
S6. Existing frontend and backend behavior must remain covered by build, tests, dependency audit, and focused authorization checks.

## Tasks

- [x] T1 — Configure explicit environment validation and CORS policy. Links: S1, S4. Route: inline. Status: complete. Commit: pending.
- [x] T2 — Protect mobile mutation routes and enforce ownership. Links: S3. Route: inline. Status: complete. Commit: pending.
- [x] T3 — Remove legacy JWT fallback and add deployment health validation. Links: S2, S5. Route: inline. Status: complete. Commit: pending.
- [x] T4 — Run focused checks and full verification. Links: S6. Route: inline. Status: complete. Commit: pending.

## Log

L1: "ya ejecutemos eso"
L2: The production API currently returns HTTP 503 because the deployment package excludes `.env` and the workflow does not configure required App Settings.
L3: The audit also identified unauthenticated mobile mutations, permissive CORS, a hardcoded JWT fallback, and acceptance of legacy two-segment JWTs.
L4: T1-T3 completed with explicit JWT_SECRET validation, origin allowlisting, authenticated mobile ownership checks, legacy JWT rejection, and post-deploy health validation.
L5: Azure logs identified the root cause: `.gitignore` excluded `src/server/scripts/seedTelegramHomologacion.ts`, causing `ERR_MODULE_NOT_FOUND` and exit code 1 during startup.
L6: The user paused manual ZIP deployment because Azure updates automatically from GitHub. The remaining delivery step must use the repository workflow, without committing or pushing unless explicitly requested.
L7: Verified live CORS failure: Azure Static Web App `Trakingwin-dashboard-fronted` runs on `https://polite-island-018b43b0f.5.azurestaticapps.net` (regional `.5` subdomain), whereas `cors.ts` defaulted to `https://polite-island-018b43b0f.azurestaticapps.net` (404). Updated `cors.ts` and `cors.test.ts`, deduplicated route mounts and startup Telegram seed in `server.ts` / `src/server/services/index.ts`, added `closeTelegramSqlPool()` on shutdown, and moved seed execution inside `app.listen`.
