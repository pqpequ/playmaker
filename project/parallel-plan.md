# Playmaker — Parallel Execution Plan & Agent Contracts

**Status:** Approved  
**Goal:** Deliver a verified, deployed **`first-useful`** release fast by running 4 specialist engineering agents concurrently with strictly disjoint file ownership, then iterate cleanly into Milestone 2 (Expansion).

---

## 1. Step 0: Pre-Fanout Bootstrap (Sequential — 5 Minutes)

Before fanning out parallel agents, the Lead Architect / Orchestrator creates the shared project skeleton so Agents 2, 3, and 4 never collide on shared root configs or type definitions:

- `playmaker/.gitignore`
- `playmaker/web/package.json` (Next.js 15, React 19, TypeScript, Tailwind CSS, `pg`, `@types/pg`, `lucide-react`, `vitest`)
- `playmaker/web/tsconfig.json` (strict mode enabled)
- `playmaker/web/next.config.ts` (`output: "standalone"`)
- `playmaker/web/postcss.config.mjs` & `playmaker/web/src/app/globals.css`
- `playmaker/web/src/types/api.ts` (copied verbatim from [api-contract.md](./api-contract.md))

Once Step 0 is committed to `main`, all 4 agents can build simultaneously with **zero overlapping file paths**.

---

## 2. Parallel Workstreams & Disjoint File Ownership

| Agent | Exclusive File Ownership | Authoritative Specs | Deliverables (Milestone 1 `first-useful`) |
|---|---|---|---|
| **Agent 1: Data & ETL Engineer** | `db/migrations/**`<br>`pipeline/**` | [data-model.md](./data-model.md)<br>[decisions.md](./decisions.md) | • `db/migrations/001_init.sql` (`raw`, `core`, `mart`, `app` schemas + indexes)<br>• Python 3.12 `uv` project (`pipeline/pyproject.toml`, `sources.py` with Local + GCS readers, `transform.py`, `loader.py`, `build_marts.sql`, `cli.py`)<br>• `pytest` suite verifying all baseline invariants, double-run idempotency, generalized restatement, and failure rollback |
| **Agent 2: Backend & API Engineer** | `web/src/lib/**`<br>`web/src/app/api/**`<br>`web/tests/**` | [api-contract.md](./api-contract.md)<br>[ranking-and-workflows.md](./ranking-and-workflows.md)<br>[data-model.md](./data-model.md) | • `web/src/lib/db.ts` (`pg` pool supporting TCP + `/cloudsql/` Unix sockets)<br>• `web/src/lib/scoring.ts` (pure 0–100 scorer, STH Add-On mode, 1-line reason generator + Vitest unit tests)<br>• `web/src/lib/queries.ts` (parameterized SQL queries)<br>• Route Handlers: `/api/health`, `/api/games`, `/api/reps`, `/api/call-list`, `/api/fans/[fanId]` |
| **Agent 3: Frontend & UX Engineer** | `web/src/app/layout.tsx`<br>`web/src/app/page.tsx`<br>`web/src/components/**` | [ranking-and-workflows.md](./ranking-and-workflows.md)<br>[api-contract.md](./api-contract.md) | • Persistent header with **Freshness Badge**, Rep Selector (persisted in URL + `localStorage`), and nav<br>• 21-game **Game Selector Strip** with revenue gap, attainment badge, and `G15` Rescheduled tag<br>• **Season & Premium Add-On Mode** banner<br>• **Filter Chips** + instant search + ranked **Call Sheet Table** (score pill + 5-bar breakdown popover, `tel:` phone + copy, 1-line reason, soft cooldown / unsub badges)<br>• **Fan Detail Slide-Over Drawer** (contact info, score breakdown, ticket holdings, email timeline) |
| **Agent 4: DevOps & Infra Engineer** | `docker-compose.yml`<br>`.env.example`<br>`Makefile`<br>`pipeline/Dockerfile`<br>`web/Dockerfile`<br>`cloudbuild.yaml`<br>`infra/**`<br>`README.md` | [architecture.md](./architecture.md) | • One-command `docker compose up --build` (Postgres 16 + ETL init + Web on `:3000`)<br>• Multi-stage standalone `web/Dockerfile` & `uv`-based `pipeline/Dockerfile`<br>• `cloudbuild.yaml` CI/CD (test → build → push → deploy Cloud Run Service & Job)<br>• `infra/gcp-setup.sh` bootstrap script (Artifact Registry, GCS, Cloud SQL, Cloud Run, Cloud Scheduler)<br>• Clean `README.md` with local run, ETL refresh, and GCP deploy commands |

> **Contract Discipline Rule:** If any agent discovers a needed change to `web/src/types/api.ts` or `db/migrations/001_init.sql`, it flags the Orchestrator immediately so the spec and shared contract stay synchronized before merging.

---

## 3. Integration & Verification Gate (`first-useful` Tag)

After Agents 1–4 complete their Milestone 1 workstreams:

1. **Automated Tests Pass:**
   - `pipeline`: `pytest` passes all unit tests, baseline invariants (`67,497` orders, `$16,881,831.42` net rev, `20,347` fans, `454` DNC, `7,332` callable, `G15` rescheduled), double-run idempotency, and simulated rollback.
   - `web`: `npx tsc --noEmit` (zero strict TypeScript errors) + `npm test` (scoring & reason generator tests pass).
2. **One-Command Local Smoke Test:**
   - `docker compose up --build` boots cleanly from scratch, loads all CSVs + Jan 5 restatement, and serves `http://localhost:3000`.
   - Verify `GET /api/health` returns `200 OK` (`dataThroughDate: "2027-01-11"`).
   - Verify Inside Sales (`R11`), Group Sales (`R07`), Season & Premium (`R01` in STH Add-On Mode), and Manager (`ALL`) views render accurately with zero DNC fans and fast response times.
   - Re-run `docker compose run --rm etl` and verify identical counts and metrics.
3. **Production Deployment (GCP):**
   - Upload CSV drops + `corrections/` to GCS bucket.
   - Run `playmaker-etl` Cloud Run Job against Cloud SQL and verify `mart.data_freshness`.
   - Deploy `playmaker-web` Cloud Run Service and verify live HTTPS URL + `/api/health`.
4. **Tag Release:** Commit incrementally on `main` and create git tag **`first-useful`**.

---

## 4. Milestone 2 (Post-`first-useful` Expansion)

Runs cleanly on top of the exact same `core` and `mart` tables with zero schema rewrites:

| Agent | Milestone 2 Scope | Exclusive Paths |
|---|---|---|
| **Agent 2 (Backend)** | Implement `GET /api/pacing` and `GET /api/insights` (Team/Rep coverage, Unassigned CRM Pool, `$3.39M` Whitespace Buyers, recovery signals); optionally add `POST/GET /api/call-outcomes` backed by `app.call_outcomes`. | `web/src/lib/queries.ts`<br>`web/src/app/api/pacing/**`<br>`web/src/app/api/insights/**` |
| **Agent 3 (Frontend)** | Build Manager Game Pacing Dashboard (`/pacing` with 21-game table, section breakdown, `G15` callout, `"Open Call List →"` links) and Sales Director Monday-Morning Insights (`/insights` with Unassigned & Whitespace coverage cards, top unworked tables, and rep workload health). | `web/src/app/pacing/**`<br>`web/src/app/insights/**`<br>`web/src/components/pacing/**`<br>`web/src/components/insights/**` |
| **Agent 4 (DevOps)** | Add Cloud Monitoring alert policy templates / Scheduler verification docs and polish `README.md` with live URL & operational runbook. | `infra/**`<br>`README.md` |
