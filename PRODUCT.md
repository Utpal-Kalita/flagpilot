# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary: engineers and on-call staff** on teams that release features through Flagsmith. They are watching a rollout in progress, or they have just been alerted that one is going wrong. Their job is to decide quickly and confidently whether to pull a feature back, and then to know for certain that the pull-back happened.
- **Secondary: hackathon judges** (Toggle Wars, WeMakeDevs × Flagsmith, Track 2) evaluating the demo. Per the original brief, they must understand what FlagPilot does within 10 seconds and be able to run the whole incident-to-rollback journey without help.

## Product Purpose

FlagPilot is a safety console for feature rollouts on Flagsmith. A team connects an application and releases a feature to a percentage of users. FlagPilot monitors errors, latency and traffic for the exposed users. When a metric crosses a configured threshold, it opens an incident and prepares a single rollback proposal (exposure to 0%). The rollback executes in Flagsmith only after a person explicitly approves it. FlagPilot then verifies the new exposure and marks the incident mitigated.

Success means that a failing feature is pulled back by a person who understood exactly what they approved. Afterwards the audit trail shows who decided, what changed and how it was verified.

## Positioning

A deterministic safety tool, not an AI agent. Incidents open on fixed thresholds, never on predictions or model judgement. No rollback runs without explicit human approval. Flagsmith executes the change, and FlagPilot verifies the result by evaluating sample identities against Flagsmith. The human-approved rollback is the product's centrepiece.

## Operating Context

- Flagsmith holds the feature flags and rollout percentages. FlagPilot's backend (FastAPI, `backend/`) is the only component holding Flagsmith management credentials. The browser never receives them.
- Rollout plans are staged (for example 10, 25, 50 and 100%), and every stage is approved by a person.
- Telemetry comes from instrumented apps. The demo source is DemoShop (`sample-app/`), which sends clearly labelled synthetic traffic.
- The dashboard runs in two modes. **Sandbox** simulates Demo Shop in the browser with no Flagsmith calls. **Live workspace** uses Supabase Auth and the real backend and Flagsmith.
- Hosting: Render free instances, which can take about 50 seconds to wake.

## Capabilities and Constraints

- Detection rules (from `backend/app/detection.py`):
  - Checkout failure rate: 10% threshold, minimum 20 samples.
  - Payment failure rate: 10% threshold, minimum 20 samples.
  - Error rate: 5% threshold, minimum 50 samples.
  - Exposed-cohort checkout and payment failure rates: 10% threshold, minimum 10 samples.
- Rollback: approval calls `/api/incidents/{id}/approve-rollback`, which disables the flag in the environment. Rejection calls `/api/incidents/{id}/reject`.
- Verification: `/api/rollouts/{id}/allocation-check` evaluates sample identities (200 by default) against Flagsmith.
- Audit log: every detection, proposal, decision, execution and verification is recorded.
- Existing API contracts must not break. Working backend behaviour is not rewritten for frontend work.
- Rules from the original brief:
  - No AI chatbots, AI-generated recommendations or AI branding.
  - Never fake a successful Flagsmith operation.
  - Simulated traffic is clearly distinguished from production metrics.
  - Mock or demo data stays separate from real integration data.
- The backend's internal actor names (for example `monitoring-agent`) are not user-facing language.

## Brand Commitments

- Name: **FlagPilot**.
- Voice: plain, factual, engineer to engineer. The voice is calm and specific, never hype.
- Terminology: exposure, rollout, threshold, incident, rollback proposal, approval, verification, mitigated.

## Evidence on Hand

- Verified on the hosted stack (README): 239 synthetic shoppers on a 50% plan tripped the exposed payment-failure rule at 10.2% observed against a 2% baseline. Rollback required approval, and allocation then read 0%.
- Real app screenshots captured from the sandbox: `frontend/public/shots/` (overview, approval, complete, activity).
- No customers, testimonials, usage figures or press exist. Do not fabricate any.

## Product Principles

1. **A person decides.** Nothing changes production without explicit human approval, and the screen makes that unmistakable.
2. **Show the proof.** Every claim of success is backed by a real Flagsmith response or a verification sample.
3. **Simulated is always labelled.** Synthetic data is never presented as production data.
4. **Deterministic over clever.** Fixed, explainable rules, with the threshold shown beside the observed value.
5. **The approval is the centrepiece.** The incident-to-rollback path is the most obvious route in the product.

## Accessibility & Inclusion

No product-specific standard has been established. Default to WCAG 2.2 AA. Status is never conveyed by colour alone.
