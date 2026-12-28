# Playmaker — Next Steps & Product Backlog

Tracks remaining operational rollout tasks and future improvements for Playmaker.
For the immediate feature expansion scope, see [Milestone 2 Plan](./milestone-2.md).

---

## Immediate Feature Expansion
- See **[milestone-2.md](./milestone-2.md)** for the full breakdown:
  - Manager Game Pacing Dashboard (`/pacing`)
  - Dedicated Sales Director Monday-Morning Insights page (`/insights`)
  - Rep Call-Outcome Logging (`app.call_outcomes`)

---

## Production Rollout & Operations (GCP)
- [ ] Push `main` and `first-useful` tag to remote repository.
- [ ] Complete GCP bootstrap (`./infra/gcp-setup.sh`) and upload source CSV drops + `corrections/` to Cloud Storage.
- [ ] Run Cloud Build (`cloudbuild.yaml`) and execute `playmaker-etl` Cloud Run Job to populate Cloud SQL.
- [ ] Verify live HTTPS URL + `GET /api/health` (`200 OK`) and add the live URL to `README.md`.
- [ ] Connect GitHub push-to-`main` Cloud Build trigger and configure Cloud Monitoring alerts (Cloud Run Job failures + `/api/health` HTTP `503` uptime check).

---

## Future Improvements & Backlog

### Cloud & Infrastructure
- [ ] **Move to Azure:** Migrate hosting and data services to Microsoft Azure (Azure Container Apps, Azure Database for PostgreSQL Flexible Server, Azure Blob Storage, Microsoft Entra ID) to align with the organization's existing Azure cloud footprint.
- [ ] **Replace Infra Scripts with Terraform:** Replace imperative shell provisioning (`infra/gcp-setup.sh`) with declarative, versioned Terraform modules and remote state management across dev/staging/prod environments.
- [ ] **Incremental / Partitioned ETL:** Transition `core.fact_order_line` and `core.fact_email_event` from full atomic reload to incremental/partitioned loads as multi-season history scales into tens of millions of rows.
- [ ] **Read-Replica / Caching Layer:** Add response caching or managed read replicas if concurrent usage grows well beyond the 50-user sales org.

### Data Integrations & Observability
- [ ] **Direct Connections to Source Systems (APIs):** Explore direct API/webhook integrations with the CRM, ticketing platform, and email provider to reduce latency (moving beyond nightly flat-file drops) and enable bi-directional CRM write-back.
- [ ] **Per-Source Freshness Lineage & In-App Failure Banner:** Extend `ADR-008` with per-source watermarks (`raw.etl_run_sources`) and an explicit in-app warning banner when a nightly load fails.
- [ ] **Automated Data Anomaly Checks:** Alert when nightly row volume or daily revenue swings outside expected bands (e.g., truncated vendor export).

### Sales Workflows, Channels & Automation
- [ ] **Integrate More Communication Channels for Sales Reps:** Support multi-channel outreach directly from Playmaker (email, WhatsApp, SMS, etc.) alongside click-to-dial phone numbers, honoring per-channel opt-out compliance (`do_not_call`, `email_unsubscribed`, SMS opt-outs).
- [ ] **Automated Communication to Recover Missing Fan Data:** Explore automated outreach workflows (e.g., triggered email / preference-center links) to capture missing contact information — especially phone numbers and CRM profiles for the 5,267 Whitespace Buyers and 1,368 CRM contacts currently missing a phone number.
- [ ] **Closed-Loop Conversion Attribution:** Tie logged outreach in `app.call_outcomes` to subsequent `core.fact_order_line` purchases within 7–14 days to measure rep ROI and empirically calibrate ranking weights.
- [ ] **Suppression-Checked Email Outreach Export:** One-click CSV export of high-spend Whitespace Buyers strictly filtered by `is_email_outreach_eligible = TRUE` (excluding unsubscribes and bounces).
- [ ] **Team-Specific Ranking Presets:** Allow managers to save or switch scoring presets for special pushes (e.g., Rivalry Week, Group Night, Partial Plan Renewal).

### Security & Quality
- [ ] **Authentication & RBAC:** Integrate identity-provider login (Entra ID / Google Workspace / IAP) so reps land directly on their own book while Manager/Director views (`/pacing`, `/insights`, `All Reps`) are role-gated.
- [ ] **Automated E2E & Accessibility Smoke Tests:** Add lightweight Playwright E2E tests covering core call-list, drawer, and pacing workflows once UI patterns stabilize.
