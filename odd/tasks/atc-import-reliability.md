Objective: Make large ATC imports complete reliably, expose materialization progress, and preserve the last valid materialized table until a replacement is ready.
Branch: feat/atc-import-reliability
Delivery: single-pr; forecast: ~450 authored lines; test runner: npm test, npm run build

## Specs

### S1 — Reduce and measure materialization work
User request: “Por alguna razon sigue siendo muy lento y no termina de cargar, necesito que sea mas rapido al cargar sin problema. que podriamos hacer?”
Acceptance: Increase safe database write/query batch sizes in the ATC materializer and expose phase/progress timings without changing matching results. Verify with focused tests and `npm test`.

### S2 — Run the final materialization as a tracked job
User authorization: “haz un plan de accion y ejecutalo”
Accepted scope from the preceding recommendation: “ejecutar el cruce como tarea en segundo plano, mostrar su progreso y publicar el resultado al completar.”
Acceptance: Final import submission returns promptly with a job ID; authenticated status polling reports queued/running/completed/failed state and progress; failures are explicit. Existing synchronous callers remain supported unless they opt into asynchronous handling. Verify API, UI, and full test suite.

### S3 — Publish rebuilt materialization atomically
Accepted scope from the preceding recommendation: “construir en una tabla temporal y reemplazar la actual al final”.
Acceptance: Build into a shadow table and atomically swap only after the rebuild succeeds; on failure, the currently published `mat_atc_llamadas_360` remains queryable and unchanged. Serialize rebuild jobs across application instances and test the state transitions and swap contract.

### S4 — Preserve the existing import/matching behavior
Acceptance: Keep the current row normalization, match-selection rules, retry policy, payload ceiling, authorization, and final-only materialization semantics. Run `npm run build` and `npm test`.

Assumption: Multiple imports are queued and processed sequentially rather than rejected; job state is stored in MySQL so status polling works across application instances.

## Tasks
- T1 — Optimizing and instrumenting materialization, S1; inline; done; commit: bc089fd
- T2 — Adding persistent background import jobs and atomic publication, S2-S4; inline; pending; commit: —

## Log
- L1 — User request verbatim: “haz un plan de accion y ejecutalo”
- L2 — Current evidence: `rebuildMatAtcLlamadas360` reads all calls and eligible orders, matches in memory, then issues sequential 350-row materialized inserts; the final import request awaits this rebuild. Schedule lookups are issued in 500-ID chunks.
- L3 — T1 implementation: increased the materialized insert batch and schedule lookup chunks to 1,000, and added throttled phase, row-progress, total elapsed, and per-phase elapsed reporting to `rebuildMatAtcLlamadas360`. Matching and publication logic are unchanged in T1.
- L4 — T1 verification: `npm test -- src/server/utils/chunks.test.ts` passed (2 tests); `npm test` passed (3 files, 6 tests); `npm run build` passed. `git diff --check` passed. The pre-existing deletion of `src/views/atcLlamadasUpload.test.ts` remains untouched.
- L5 — T1 committed as `bc089fd` (`perf(atc): batch materialization and report progress`); the unrelated user deletion remains unstaged.
