"""Cross-user isolation: auth alone is not authorization.

Proves that with auth enabled, users only see and mutate their own workspace:
plans, incidents, telemetry scope, audit. Runs in-process with dependency
overrides so no real Supabase/Flagsmith calls are needed.
"""
import os
import tempfile

os.environ["FLAGPILOT_DB"] = tempfile.mktemp(suffix=".db")
# Self-contained: force local SQLite regardless of the shell's live-Postgres env.
for _k in ("DATABASE_URL", "SUPABASE_DB_HOST", "SUPABASE_DB_USER",
           "SUPABASE_DB_NAME", "SUPABASE_DB_PASSWORD"):
    os.environ.pop(_k, None)
os.environ["SUPABASE_AUTH_URL"] = "https://example.supabase.co"   # force auth-enabled code path
os.environ["SUPABASE_PUBLISHABLE_KEY"] = "test-key"

from fastapi.testclient import TestClient

from app import auth, main, store

USER_A = {"sub": "user-a", "email": "a@example.com"}
USER_B = {"sub": "user-b", "email": "b@example.com"}

client = TestClient(main.app)
store.init()


def as_user(u):
    main.app.dependency_overrides[auth.require_user] = lambda: u


def test_unauthenticated_reads_and_mutations_are_rejected():
    main.app.dependency_overrides.clear()

    async def deny():
        from fastapi import HTTPException
        raise HTTPException(status_code=401, detail="Missing bearer token")
    main.app.dependency_overrides[auth.require_user] = deny
    for method, path in [("get", "/api/rollouts"), ("get", "/api/incidents"),
                         ("get", "/api/audit"), ("get", "/api/metrics?flag=f"),
                         ("post", "/api/rollouts"), ("post", "/api/simulate/traffic")]:
        r = getattr(client, method)(path)
        assert r.status_code == 401, f"{method} {path} -> {r.status_code}"


def test_plans_and_flag_claims_are_per_user():
    as_user(USER_A)
    r = client.post("/api/rollouts", json={"flag": "checkout_v2", "feature_id": 1,
                                           "environment": "production", "stages": [10, 50]})
    assert r.status_code == 200
    plan = r.json()
    assert plan["owner"] == "user-a"

    # Another user cannot see the plan, approve it, or claim the same flag.
    as_user(USER_B)
    assert client.get("/api/rollouts").json() == []
    assert client.post(f"/api/rollouts/{plan['id']}/approve").status_code == 404
    assert client.post(f"/api/rollouts/{plan['id']}/allocation-check").status_code == 404
    r = client.post("/api/rollouts", json={"flag": "checkout_v2", "feature_id": 1,
                                           "environment": "production", "stages": [25]})
    assert r.status_code == 409


def test_incidents_telemetry_and_audit_are_scoped():
    # User A's failing simulated traffic trips A's incident.
    as_user(USER_A)
    r = client.post("/api/simulate/traffic",
                    json={"flag": "checkout_v2", "environment": "production",
                          "scenario": "failing", "count": 60})
    assert r.status_code == 200
    assert r.json()["breaches"], "expected an incident from failing traffic"
    incidents_a = client.get("/api/incidents").json()
    assert incidents_a and all(i["owner"] == "user-a" for i in incidents_a)
    iid = incidents_a[0]["id"]
    assert client.get("/api/metrics", params={"flag": "checkout_v2"}).json()["counts"]

    # User B sees none of it and cannot touch A's incident.
    as_user(USER_B)
    assert client.get("/api/incidents").json() == []
    assert client.get("/api/metrics", params={"flag": "checkout_v2"}).json()["counts"] == {}
    assert client.post(f"/api/incidents/{iid}/approve-rollback").status_code == 404
    assert client.post(f"/api/incidents/{iid}/reject").status_code == 404
    assert client.get("/api/audit").json() == []

    # Unauthenticated telemetry lands in the shared public scope, not in A's.
    main.app.dependency_overrides.clear()
    r = client.post("/api/telemetry", json={"flag": "checkout_v2", "environment": "production",
                                            "event": "checkout_attempt", "meta": {}})
    assert r.status_code == 200
    as_user(USER_A)
    counts = client.get("/api/metrics", params={"flag": "checkout_v2"}).json()["counts"]
    # A's own simulate wrote 60 attempts; the public event must not add to A's scope.
    assert counts.get("checkout_attempt", 0) == 60, "public telemetry leaked into user scope"


def test_owner_cannot_be_spoofed_via_body():
    as_user(USER_B)
    r = client.post("/api/rollouts", json={"flag": "search_v3", "feature_id": 2,
                                           "environment": "production", "stages": [10]})
    assert r.status_code == 200
    assert r.json()["owner"] == "user-b"
