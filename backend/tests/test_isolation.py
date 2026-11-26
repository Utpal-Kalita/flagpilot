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
    FAKE_FLAGS.append({"id": fid, "name": name, "description": description})
    return {"id": fid, "name": name, "description": description}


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



# ---- flag creation is a write: reconcile, never duplicate or mis-assign ----

import httpx


def _reset():
    FAKE_FLAGS[:] = [{"id": 1, "name": "shared_checkout"}]


def _count(name):
    return sum(1 for f in FAKE_FLAGS if f["name"] == name)


def test_timeout_after_success_reconciles_without_duplicate():
    real = flagsmith_client.create_feature

    async def created_then_lost(name, description=""):
        await _fake_create_feature(name, description)  # the write lands upstream
        raise httpx.ConnectTimeout("response lost")

    flagsmith_client.create_feature = created_then_lost
    try:
        as_user(USER_A)
        r = client.post("/api/flags", json={"name": "lost_response_flag"})
        assert r.status_code == 200, r.text            # reconciled, not an error
        assert _count("lost_response_flag") == 1        # no duplicate
        assert store.flag_record("lost_response_flag")["owner"] == "user-a"
        assert store.flag_record("lost_response_flag")["feature_id"] == r.json()["id"]
        # a user retry after the fact adopts the same feature, still one upstream
        r2 = client.post("/api/flags", json={"name": "lost_response_flag"})
        assert r2.status_code == 200 and r2.json()["id"] == r.json()["id"]
        assert _count("lost_response_flag") == 1
    finally:
        flagsmith_client.create_feature = real


def test_timeout_before_write_is_502_and_retry_is_safe():
    real = flagsmith_client.create_feature

    async def never_landed(name, description=""):
        raise httpx.ConnectTimeout("no connection")

    flagsmith_client.create_feature = never_landed
    try:
        as_user(USER_A)
        r = client.post("/api/flags", json={"name": "never_landed_flag"})
        assert r.status_code == 502
        assert _count("never_landed_flag") == 0          # no orphan upstream
        assert "never_landed_flag" not in names(client.get("/api/flags"))
    finally:
        flagsmith_client.create_feature = real
    r = client.post("/api/flags", json={"name": "never_landed_flag"})
    assert r.status_code == 200 and _count("never_landed_flag") == 1


def test_duplicate_name_across_users_cannot_take_over():
    as_user(USER_A)
    assert client.post("/api/flags", json={"name": "dup_name_flag"}).status_code == 200
    fid = store.flag_record("dup_name_flag")["feature_id"]
    as_user(USER_B)
    assert client.post("/api/flags", json={"name": "dup_name_flag"}).status_code == 404
    assert _count("dup_name_flag") == 1
    rec = store.flag_record("dup_name_flag")
    assert rec["owner"] == "user-a" and rec["feature_id"] == fid   # ownership preserved
    assert "dup_name_flag" not in names(client.get("/api/flags"))


def test_pre_existing_upstream_flag_is_never_adopted_by_a_user():
    FAKE_FLAGS.append({"id": 99, "name": "made_in_flagsmith_ui"})
    as_user(USER_B)
    assert client.post("/api/flags", json={"name": "made_in_flagsmith_ui"}).status_code == 404
    assert store.flag_record("made_in_flagsmith_ui")["owner"] != "user-b"


def test_direct_upstream_creation_race_is_never_adopted():
    """Someone creates the same name directly in Flagsmith after the admin
    reservation sweep but before the user's lookup: no operation id, so the
    user must NOT end up owning it."""
    real_seed = main._seed_flag_registry

    async def seed_then_race(feats=None):
        await real_seed(feats)
        if _count("raced_name_flag") == 0:
            FAKE_FLAGS.append({"id": 500, "name": "raced_name_flag", "description": "made by someone else"})

    main._seed_flag_registry = seed_then_race
    try:
        as_user(USER_B)
        r = client.post("/api/flags", json={"name": "raced_name_flag"})
        assert r.status_code == 409, r.text
        rec = store.flag_record("raced_name_flag")
        assert rec is None or rec["owner"] != "user-b"          # claim released, not owned
        assert "raced_name_flag" not in names(client.get("/api/flags"))
    finally:
        main._seed_flag_registry = real_seed
    # after the next sweep the raced flag is admin-reserved, still not user-b's
    as_user(USER_B)
    assert client.post("/api/flags", json={"name": "raced_name_flag"}).status_code in (404, 409)
    assert (store.flag_record("raced_name_flag") or {}).get("owner") != "user-b"


def test_lost_response_adoption_requires_matching_operation_id():
    real = flagsmith_client.create_feature

    async def created_then_lost(name, description=""):
        await _fake_create_feature(name, description)
        raise httpx.ConnectTimeout("lost")

    flagsmith_client.create_feature = created_then_lost
    try:
        as_user(USER_A)
        r = client.post("/api/flags", json={"name": "provenance_flag"})
        assert r.status_code == 200
        up = next(f for f in FAKE_FLAGS if f["name"] == "provenance_flag")
        assert store.flag_record("provenance_flag")["op_id"] in up["description"]
    finally:
        flagsmith_client.create_feature = real


def test_listing_hides_internal_operation_marker():
    as_user(USER_A)
    assert client.post("/api/flags", json={"name": "marker_hidden_flag", "description": "hello"}).status_code == 200
    listed = [f for f in client.get("/api/flags").json() if f["name"] == "marker_hidden_flag"]
    assert listed and "flagpilot-op" not in listed[0]["description"] and listed[0]["description"] == "hello"


def test_telemetry_abuse_limits():
    main.app.dependency_overrides.clear()
    main._hits.clear()
    ev = {"flag": "f", "environment": "development", "event": "e", "meta": {}}
    assert client.post("/api/telemetry", json=ev).status_code == 200   # unauthenticated: public scope only
    assert client.post("/api/telemetry", json={**ev, "meta": {"x": "y" * 5000}}).status_code == 413
    assert client.post("/api/telemetry", json={**ev, "flag": "f" * 500}).status_code == 422
    codes = [client.post("/api/telemetry", json=ev).status_code for _ in range(130)]
    assert 429 in codes and codes[0] == 200
    main._hits.clear()
