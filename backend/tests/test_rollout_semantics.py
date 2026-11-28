"""End-to-end proof that rollout stages are real percentage allocations.

Runs against a live FlagPilot backend + Flagsmith environment:
  1. prepare a rollout plan (stages [10])
  2. approve stage 1 -> segment split must serve ~10% of identities
  3. allocation-check must observe the target within a binomial tolerance
  4. simulated failing telemetry -> incident -> human-approved rollback
  5. after rollback, ~0% of identities get the flag

Requires env FLAGPILOT_API (default http://127.0.0.1:8000) and a backend whose
FLAGSMITH_MGMT_TOKEN is valid. Marked slow; not for CI without credentials.
"""
import math
import os

import pytest
import requests

API = os.environ.get("FLAGPILOT_API", "http://127.0.0.1:8000")
_TOKEN = os.environ.get("FLAGPILOT_TOKEN")
HEADERS = {"Authorization": f"Bearer {_TOKEN}"} if _TOKEN else {}
FLAG = os.environ.get("FLAGPILOT_FLAG", "new_checkout_experience")
FEATURE_ID = int(os.environ.get("FLAGPILOT_FEATURE_ID", "305649"))
TARGET = 10
N = 200

# 4-sigma binomial tolerance, floored at 3 percentage points
SE = math.sqrt(TARGET * (100 - TARGET) / N)
TOL = max(4 * SE, 3.0)


@pytest.fixture(scope="module")
def plan():
    r = requests.post(f"{API}/api/rollouts", headers=HEADERS, json={
        "flag": FLAG, "feature_id": FEATURE_ID, "environment": "development",
        "stages": [TARGET],
    }, timeout=15)
    r.raise_for_status()
    return r.json()


def test_stage_approval_allocates_target_percentage(plan):
    r = requests.post(f"{API}/api/rollouts/{plan['id']}/approve", headers=HEADERS, timeout=30)
    r.raise_for_status()
    assert r.json()["current_stage"] == 1

    r = requests.post(f"{API}/api/rollouts/{plan['id']}/allocation-check",
                      params={"n": N}, headers=HEADERS, timeout=120)
    r.raise_for_status()
    obs = r.json()
    assert obs["target_pct"] == TARGET
    assert obs["n"] == N
    assert abs(obs["observed_pct"] - TARGET) <= TOL, (
        f"observed {obs['observed_pct']}% vs target {TARGET}% "
        f"(tolerance {TOL:.1f}pp, n={N})"
    )


def test_rollback_kills_flag_for_all_identities(plan):
    # failing telemetry -> incident
    requests.post(f"{API}/api/simulate/traffic", headers=HEADERS, json={
        "flag": FLAG, "environment": "development", "scenario": "failing", "count": 300,
    }, timeout=30).raise_for_status()
    incidents = requests.get(f"{API}/api/incidents", headers=HEADERS, timeout=15).json()
    open_inc = [i for i in incidents if i["flag"] == FLAG and i["status"] == "awaiting_approval"]
    assert open_inc, "expected a rollback recommendation from failing telemetry"

    r = requests.post(f"{API}/api/incidents/{open_inc[0]['id']}/approve-rollback", headers=HEADERS, timeout=30)
    r.raise_for_status()
    assert r.json()["flagsmith"]["enabled"] is False

    # prove the kill reaches identity evaluation, not just the dashboard state
    r = requests.post(f"{API}/api/rollouts/{plan['id']}/allocation-check",
                      params={"n": N}, headers=HEADERS, timeout=120)
    r.raise_for_status()
    obs = r.json()
    assert obs["observed_pct"] <= 2.0, (
        f"after rollback {obs['observed_pct']}% of identities still get the flag"
    )

    # the plan itself must read rolled back, and every plan row for this flag
    # must carry the live flag state so no row can claim a live allocation
    plans = requests.get(f"{API}/api/rollouts", headers=HEADERS, timeout=15).json()
    own = plans[0]
    assert own["id"] == plan["id"], "plans are newest-first"
    assert own["status"] == "rolled_back", f"plan still claims {own['status']} after rollback"
    for p in plans:
        if p["flag"] == FLAG and p["environment"] == "development":
            assert p["flag_enabled_now"] is False, (
                f"plan {p['id']} ({p['status']}) does not reflect the disabled flag"
            )


def test_audit_timestamps_keep_second_precision():
    """Regression: Postgres REAL (float4) quantised epoch seconds by minutes,
    so new audit rows read as ~an hour old. Needs a live backend."""
    import time
    before = time.time()
    resp = requests.post(f"{API}/api/flags", headers=HEADERS, timeout=120,
                         json={"name": f"ts_probe_{int(before)}"})
    assert resp.status_code == 200, resp.text
    rows = requests.get(f"{API}/api/audit", headers=HEADERS, timeout=60).json()
    newest = max(r["ts"] for r in rows if r["action"] == "flag_created")
    assert abs(newest - time.time()) < 120, "audit timestamp is quantised"
    assert newest >= before - 1
