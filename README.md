# FlagPilot

Agent-supervised feature flag rollouts on Flagsmith: deterministic incident detection on live telemetry, human-approved rollback, percentage rollouts that are actually verified against identity evaluation.

Built for Toggle Wars (WeMakeDevs × Flagsmith hackathon), Track 2.

## Components

- `backend/` — FastAPI control plane: rollout plans with staged human approval, percentage allocation via Flagsmith segments, telemetry ingest, deterministic detection rules, incident workflow, audit log. Supabase Auth (per-user workspace isolation) and Supabase Postgres (SQLite locally).
- `frontend/` — Next.js dashboard: flags, staged rollout approvals with allocation proof, incidents with one-click approved rollback, audit trail.
- `sample-app/` — DemoShop, a Flask store instrumented with Flagsmith per-identity evaluation and telemetry emission, plus a load generator of clearly-labelled synthetic shoppers.
- `render.yaml` — one-click deploy of the backend on Render (free tier).

## Safety model

- Every rollout stage and every rollback is a real Flagsmith change, gated on explicit human approval in the dashboard.
- Detection is deterministic (thresholds on failure rates, including exposed-cohort rates), not LLM judgement.
- Demo traffic is synthetic and labelled as such everywhere.

## Configuration

Backend env: `FLAGSMITH_MGMT_TOKEN`, `FLAGSMITH_PROJECT_ID`, `FLAGSMITH_DEV_ENV_KEY`, `FLAGSMITH_PROD_ENV_KEY`, `SUPABASE_DB_HOST`, `SUPABASE_DB_USER`, `SUPABASE_DB_NAME`, `SUPABASE_DB_PASSWORD`, `SUPABASE_AUTH_URL`, `SUPABASE_PUBLISHABLE_KEY`. Secrets are deploy-time only; Flagsmith environment keys in code defaults are client-side evaluation keys, public by design.

## Tests

`cd backend && python3 -m pytest tests/` — rollout percentage semantics against a live Flagsmith environment, plus cross-user isolation (auth is not authorization).
