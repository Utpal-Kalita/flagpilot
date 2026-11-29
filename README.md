# FlagPilot

Agent-supervised feature flag rollouts on Flagsmith: deterministic incident detection on live telemetry, human-approved rollback, percentage rollouts that are actually verified against identity evaluation.

Built for Toggle Wars (WeMakeDevs × Flagsmith hackathon), Track 2.

## Live demo

- Demo video (2:28, unlisted): https://youtu.be/aZrJDSnMC7Y
- Cloudflare Worker (live /app controls, the build shown in the demo video): https://flagpilot.roadsense-demo.workers.dev
- App: https://flagpilot-web-66jj.onrender.com (sign up with any email; each account sees only its own flags, plans and incidents)
- API health: https://flagpilot-dl2e.onrender.com/api/health
- Hosted on Render free instances, which spin down when idle: the first request can take about 50 seconds.
- Demo traffic is synthetic. The checkout failure in the demo is a planted fault (FAIL_RATE_NEW), not an organic outage, and detection is threshold rules, not AI.
- No local app needed to try the flow: after approving a rollout stage, use "Simulate failing traffic (synthetic)" on the dashboard. It adds labelled synthetic events, detection raises an incident, and rollback needs your approval. The fuller path is the hosted DemoShop (https://flagpilot-demoshop.onrender.com, also a cold-start free instance): on a flag's dashboard card use "Open sample app for this flag". That posts a scoped ingest key by hidden form (never in a URL) and DemoShop then evaluates the flag per shopper with Flagsmith and sends synthetic telemetry to your own dashboard. The key is bound to your account and that one flag, can only write telemetry, and expires after 12 hours; there is no server-side revoke before then. Verified on the hosted stack: 239 synthetic shoppers on a 50% plan tripped the exposed payment-failure rule at 10.2% observed against a 2% baseline (threshold 10%, minimum 10 samples; an earlier 8.1% sample correctly did not trip; the planted fault rate is 15%, so a trigger on a small sample is marginal and stochastic). Rollback needed approval and allocation then read 0%.

## How FlagPilot uses Flagsmith

Flagsmith is the system that actually serves the rollout. FlagPilot has no flag logic of its own.

- Management API: creates the flag (with a provenance marker), creates a segment with a percentage-split rule for each rollout stage, applies the stage when a person approves it, and disables the feature state on an approved rollback.
- Core API (identity evaluation): after a stage or a rollback, the "Check allocation" step evaluates synthetic identities against the real Flagsmith environment and reports how many came back ON next to the target percentage. After a rollback the target is 0%.
- SDK: the sample app (DemoShop) evaluates the flag per shopper with the Flagsmith Python SDK.
- Flagsmith Cloud (api.flagsmith.com), development environment. Segments, percentage splits and feature states are used. Experimentation is not used.

What a person does in the live workspace (`/app`, sign in required): prepare a staged rollout for a flag, approve each stage, check allocation, send labelled synthetic traffic, review a rollback proposal, approve it. Every step calls the backend, which writes an audit record and calls Flagsmith. The older sandbox mode in the same UI is a browser-only simulation and says so; it never calls Flagsmith.

Verified on 2026-11-29 with a test account (flag `hosted_checkout_demo`, development): the 10% stage read back as 25 of 200 synthetic identities ON (12.5%, a small-sample variance around the target), the 25% stage was approved, failing synthetic traffic opened an incident, the approved rollback disabled the feature state, and an independent read of the Flagsmith edge API for 60 fresh identities returned 0 ON.

## Run it yourself

1. Create a Flagsmith project and a free-tier management token, plus a Supabase project for auth and Postgres.
2. Backend: set the env variables under Configuration, then `cd backend && pip install -r requirements.txt && uvicorn app.main:app` (SQLite is used when no Postgres host is set).
3. Frontend: `cd frontend && npm install`, set `NEXT_PUBLIC_FLAGPILOT_API`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (and optionally `NEXT_PUBLIC_DEMOSHOP_URL`), then `npm run dev`.
4. Sign up, open `/app`, choose the live workspace, create a flag, prepare a rollout and approve stage 1.

## Components

- `backend/` — FastAPI control plane: rollout plans with staged human approval, percentage allocation via Flagsmith segments, telemetry ingest, deterministic detection rules, incident workflow, audit log. Supabase Auth (per-user workspace isolation) and Supabase Postgres (SQLite locally).
- `frontend/` — Next.js dashboard: flags, staged rollout approvals with allocation proof, incidents with one-click approved rollback, audit trail.
- `sample-app/` — DemoShop, a Flask store instrumented with Flagsmith per-identity evaluation and telemetry emission, plus a load generator of clearly-labelled synthetic shoppers.
- `render.yaml` — one-click deploy of the backend on Render (free tier).

## Safety model

- Every rollout stage and every rollback is a real Flagsmith change, gated on explicit human approval in the dashboard.
- Detection is deterministic (thresholds on failure rates, including exposed-cohort rates), not LLM judgement.
- Demo traffic is synthetic and labelled as such everywhere.

## Honesty boundaries

- GitHub: the user pastes a personal access token (no OAuth app). It is stored encrypted and never returned or logged. The repository scan is regex based and labelled "not AI". Pull-request creation is not built.
- AI: no runtime provider is configured by default. When configured (free-tier Gemini via its OpenAI-compatible endpoint, model `gemini-3.5-flash-lite`), only the feature description typed by the user is sent: no repo paths, code or credentials, and incident assessment never calls the provider. The UI shows Google's free-tier data-use warning. "Describe a feature" proposals come from rule-based logic, are schema-validated, labelled `deterministic`, default to flag OFF and create nothing until approved. If a provider is configured, its output must pass the same schema or the deterministic fallback is used and marked.
- Telemetry: unauthenticated writes land in an isolated "public" scope with size limits and rate limits (429/413). This is abuse limiting, not a claim of full security.
- Flags are only created upstream with a provenance marker; a same-name flag FlagPilot did not write is refused (409), never adopted.

## GitHub actions (preview then confirm)

- Scan: read-only token is enough. Opening any pull request needs Contents and Pull requests write access and an explicit confirm.
- Cleanup PR (`/api/github/cleanup-pr`): adds a usage checklist file only. It does not remove flag code.
- Code-modification PR (`/api/github/propose-patches`, `/api/github/patch-pr`): deterministic transform (not AI) of hard-coded `ENABLE_`/`FEATURE_`/`FF_`/`FLAG_` constants in Python files that already create a Flagsmith client. Everything else is listed as manual.
- Verified with fake GitHub clients and a mocked-API UI test only. No real GitHub repository has been exercised. Automated test execution is not built.

## Configuration

Backend env: `FLAGSMITH_MGMT_TOKEN`, `FLAGSMITH_PROJECT_ID`, `FLAGSMITH_DEV_ENV_KEY`, `FLAGSMITH_PROD_ENV_KEY`, `SUPABASE_DB_HOST`, `SUPABASE_DB_USER`, `SUPABASE_DB_NAME`, `SUPABASE_DB_PASSWORD`, `SUPABASE_AUTH_URL`, `SUPABASE_PUBLISHABLE_KEY`. Also: `FLAGPILOT_SECRET_KEY` (Fernet key encrypting stored GitHub tokens), `FLAGPILOT_ADMIN_OWNER` (Supabase user id that owns admin-reserved shared flags), optional `FLAGPILOT_AI_PROVIDER_URL`, `FLAGPILOT_AI_API_KEY`, `FLAGPILOT_AI_MODEL`. Secrets are deploy-time only; Flagsmith environment keys in code defaults are client-side evaluation keys, public by design.

## Tests

`cd backend && python3 -m pytest tests/` — rollout percentage semantics against a live Flagsmith environment, plus cross-user isolation (auth is not authorization).
