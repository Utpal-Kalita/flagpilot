"""Cross-user isolation: auth alone is not authorization.

Proves specific properties, in-process with dependency overrides and a fake
Flagsmith client (no network): per-user flag registry (no enumeration, no
squatting), admin reservation of pre-existing shared flags, per-owner plans,
incidents, telemetry scope and audit.
"""
import os
import tempfile

os.environ["FLAGPILOT_DB"] = tempfile.mktemp(suffix=".db")
# Self-contained: force local SQLite regardless of the shell's live-Postgres env.
for _k in ("DATABASE_URL", "SUPABASE_DB_HOST", "SUPABASE_DB_USER",
           "SUPABASE_DB_NAME", "SUPABASE_DB_PASSWORD", "FLAGPILOT_ADMIN_OWNER"):
    os.environ.pop(_k, None)
os.environ["SUPABASE_AUTH_URL"] = "https://example.supabase.co"   # force auth-enabled code path
os.environ["SUPABASE_PUBLISHABLE_KEY"] = "test-key"

from fastapi.testclient import TestClient

from app import auth, flagsmith_client, main, store

USER_A = {"sub": "user-a", "email": "a@example.com"}
USER_B = {"sub": "user-b", "email": "b@example.com"}
ADMIN = {"sub": "admin", "email": "admin@example.com"}

# Fake Flagsmith project: starts with one pre-existing shared flag.
FAKE_FLAGS = [{"id": 1, "name": "shared_checkout"}]


async def _fake_list_features():
    return [dict(f) for f in FAKE_FLAGS]


async def _fake_create_feature(name, description=""):
    fid = max(f["id"] for f in FAKE_FLAGS) + 1
    FAKE_FLAGS.append({"id": fid, "name": name})
    return {"id": fid, "name": name}


flagsmith_client.list_features = _fake_list_features
flagsmith_client.create_feature = _fake_create_feature

client = TestClient(main.app)
store.init()


def as_user(u):
    main.app.dependency_overrides[auth.require_user] = lambda: u


def names(resp):
    return {f["name"] for f in resp.json()}


def test_unauthenticated_reads_and_mutations_are_rejected():
    main.app.dependency_overrides.clear()

    async def deny():
        from fastapi import HTTPException
        raise HTTPException(status_code=401, detail="Missing bearer token")
    main.app.dependency_overrides[auth.require_user] = deny
    for method, path in [("get", "/api/flags"), ("get", "/api/rollouts"),
                         ("get", "/api/incidents"), ("get", "/api/audit"),
                         ("get", "/api/metrics?flag=f"),
                         ("post", "/api/flags"), ("post", "/api/rollouts"),
                         ("post", "/api/simulate/traffic")]:
        r = getattr(client, method)(path)
        assert r.status_code == 401, f"{method} {path} -> {r.status_code}"


def test_shared_flags_reserved_to_admin_and_not_enumerable():
    as_user(USER_A)
    # A pre-existing Flagsmith flag is reserved to admin, invisible to others.
    assert names(client.get("/api/flags")) == set()
    r = client.post("/api/rollouts", json={"flag": "shared_checkout", "feature_id": 1,
                                           "environment": "production", "stages": [10]})
    assert r.status_code == 404
    as_user(ADMIN)
    assert names(client.get("/api/flags")) == {"shared_checkout"}
    r = client.post("/api/rollouts", json={"flag": "shared_checkout", "feature_id": 1,
                                           "environment": "production", "stages": [10]})
    assert r.status_code == 200


def test_created_flags_are_owned_and_not_squattable():
    as_user(USER_A)
    r = client.post("/api/flags", json={"name": "mine_flag", "description": ""})
    assert r.status_code == 200
    assert names(client.get("/api/flags")) == {"mine_flag"}
    r = client.post("/api/rollouts", json={"flag": "mine_flag", "feature_id": 2,
                                           "environment": "production", "stages": [10, 50]})
    assert r.status_code == 200
    plan = r.json()
    assert plan["owner"] == "user-a"

    as_user(USER_B)
    # No enumeration: B cannot see A's flag or the admin's shared flag.
    assert names(client.get("/api/flags")) == set()
    # No squatting: cannot plan on, approve, or probe another user's flag/plan.
    assert client.post("/api/rollouts", json={"flag": "mine_flag", "feature_id": 2,
                                              "environment": "production",
                                              "stages": [25]}).status_code == 404
    assert client.get("/api/rollouts").json() == []
    assert client.post(f"/api/rollouts/{plan['id']}/approve").status_code == 404
    assert client.post(f"/api/rollouts/{plan['id']}/allocation-check").status_code == 404
    # Cannot shadow-register someone else's flag name.
    assert client.post("/api/flags", json={"name": "mine_flag"}).status_code == 404


def test_incidents_telemetry_and_audit_are_scoped():
    as_user(USER_A)
    r = client.post("/api/simulate/traffic",
                    json={"flag": "mine_flag", "environment": "production",
                          "scenario": "failing", "count": 60})
    assert r.status_code == 200
    assert r.json()["breaches"], "expected an incident from failing traffic"
    incidents_a = client.get("/api/incidents").json()
    assert incidents_a and all(i["owner"] == "user-a" for i in incidents_a)
    iid = incidents_a[0]["id"]
    assert client.get("/api/metrics", params={"flag": "mine_flag"}).json()["counts"]

    as_user(USER_B)
    assert client.get("/api/incidents").json() == []
    assert client.get("/api/metrics", params={"flag": "mine_flag"}).json()["counts"] == {}
    assert client.post(f"/api/incidents/{iid}/approve-rollback").status_code == 404
    assert client.post(f"/api/incidents/{iid}/reject").status_code == 404
    assert client.get("/api/audit").json() == []

    # Unauthenticated telemetry lands in the shared public scope, not in A's.
    main.app.dependency_overrides.clear()
    r = client.post("/api/telemetry", json={"flag": "mine_flag", "environment": "production",
                                            "event": "checkout_attempt", "meta": {}})
    assert r.status_code == 200
    as_user(USER_A)
    counts = client.get("/api/metrics", params={"flag": "mine_flag"}).json()["counts"]
    # A's own simulate wrote 60 attempts; the public event must not add to A's scope.
    assert counts.get("checkout_attempt", 0) == 60, "public telemetry leaked into user scope"


def test_owner_cannot_be_spoofed_via_body():
    as_user(USER_B)
    client.post("/api/flags", json={"name": "b_flag"})
    r = client.post("/api/rollouts", json={"flag": "b_flag", "feature_id": 3,
                                           "environment": "production", "stages": [10]})
    assert r.status_code == 200
    assert r.json()["owner"] == "user-b"
