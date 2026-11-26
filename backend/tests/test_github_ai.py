import os
import tempfile

os.environ["FLAGPILOT_DB"] = tempfile.mktemp(suffix=".db")
for _k in ("DATABASE_URL", "SUPABASE_DB_HOST", "SUPABASE_DB_USER",
           "SUPABASE_DB_NAME", "SUPABASE_DB_PASSWORD", "FLAGPILOT_ADMIN_OWNER"):
    os.environ.pop(_k, None)
os.environ["SUPABASE_AUTH_URL"] = "https://example.supabase.co"
os.environ["SUPABASE_PUBLISHABLE_KEY"] = "test-key"
import asyncio

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from app import ai, auth, github_integration as gh, main, store

USER_A = {"sub": "gh-a", "email": "a@example.com"}
USER_B = {"sub": "gh-b", "email": "b@example.com"}
client = TestClient(main.app)
store.init()
SECRET_TOKEN = "github_pat_FAKE_SECRET_123"


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("FLAGPILOT_SECRET_KEY", Fernet.generate_key().decode())

    async def verify(token):
        if token != SECRET_TOKEN:
            raise PermissionError
        return {"login": "octo"}

    async def repos(token):
        return [{"full_name": "octo/app", "private": True, "default_branch": "main"}]

    async def analyse(token, repo, branch, known=()):
        return {"files_scanned": 1, "flag_usages": [], "method": "x"}

    monkeypatch.setattr(gh, "verify_token", verify)
    monkeypatch.setattr(gh, "list_repos", repos)
    monkeypatch.setattr(gh, "analyse_repo", analyse)
    store.gh_delete("gh-a"); store.gh_delete("gh-b")


def as_user(u):
    main.app.dependency_overrides[auth.require_user] = lambda: u


def test_connect_rejects_bad_token_and_never_echoes_token():
    as_user(USER_A)
    assert client.post("/api/github/connect", json={"token": "nope"}).status_code == 400
    r = client.post("/api/github/connect", json={"token": SECRET_TOKEN})
    assert r.status_code == 200 and SECRET_TOKEN not in r.text
    assert SECRET_TOKEN not in client.get("/api/github/status").text
    assert SECRET_TOKEN not in (store.gh_get("gh-a")["token_enc"])  # stored encrypted


def test_connections_are_per_user_and_selection_checks_access():
    as_user(USER_A)
    client.post("/api/github/connect", json={"token": SECRET_TOKEN})
    assert client.post("/api/github/select", json={"repo": "evil/other"}).status_code == 404
    assert client.post("/api/github/select", json={"repo": "octo/app"}).status_code == 200
    assert client.post("/api/github/analyse").status_code == 200
    as_user(USER_B)
    assert client.get("/api/github/status").json()["connected"] is False
    assert client.get("/api/github/repos").status_code == 409
    assert client.post("/api/github/analyse").status_code == 409


def test_disabled_without_secret_key(monkeypatch):
    monkeypatch.delenv("FLAGPILOT_SECRET_KEY")
    as_user(USER_A)
    assert client.post("/api/github/connect", json={"token": SECRET_TOKEN}).status_code == 503


def test_analyse_source_finds_usage_and_hardcoded_flags():
    files = {"a.py": 'import flagsmith\nif flags.is_feature_enabled("new_checkout"):\n    pass\nENABLE_OLD_UI = True\n',
             "b.ts": 'client.isFeatureEnabled("beta_search")'}
    out = gh.analyse_source(files, known_flags=["new_checkout"])
    assert out["sdks_detected"] == ["flagsmith"]
    assert {u["flag"] for u in out["flag_usages"]} == {"new_checkout", "beta_search"}
    assert out["hardcoded_flags"][0]["name"] == "ENABLE_OLD_UI"
    assert out["flags_used_but_not_in_flagpilot"] == ["beta_search"]
    assert "not AI" in out["method"]


def test_ai_validation_rejects_malformed():
    for bad in ['{"decision":"explode","risk":"low","rationale":"x"}', "not json",
                '{"decision":"hold","risk":"low"}', '[]']:
        with pytest.raises(ai.AIError):
            ai.parse(bad)
    assert ai.parse('{"decision":"hold","risk":"medium","rationale":"watch"}')["decision"] == "hold"


def test_ai_without_provider_is_labelled_deterministic(monkeypatch):
    monkeypatch.delenv("FLAGPILOT_AI_PROVIDER_URL", raising=False)
    r = asyncio.run(ai.assess({"error_rate": 0.2, "threshold": 0.05}))
    assert r["source"] == "deterministic" and "rule-based" in r["fallback_reason"]
    assert r["decision"] == "rollback"


def test_ai_fake_provider_ok_and_bad_output_falls_back():
    async def good(s):
        return '{"decision":"hold","risk":"medium","rationale":"watch"}'

    async def bad(s):
        return "I think you should rollback"

    async def boom(s):
        raise TimeoutError("slow")

    assert asyncio.run(ai.assess({"error_rate": 0.01}, call=good))["source"] == "ai"
    for c in (bad, boom):
        r = asyncio.run(ai.assess({"error_rate": 0.01}, call=c))
        assert r["source"] == "deterministic" and r["fallback_reason"]


def test_proposal_schema_rejects_bad_and_enabled_by_default():
    base = {"flag_name": "new_checkout", "default_enabled": False, "integration_points": [], "steps": ["a"]}
    assert ai.validate_proposal(base)["flag_name"] == "new_checkout"
    for bad in ({**base, "flag_name": "Bad Name"}, {**base, "default_enabled": True},
                {**base, "integration_points": [{"path": 1}]}, {**base, "steps": "x"}, []):
        with pytest.raises(ai.AIError):
            ai.validate_proposal(bad)


def test_deterministic_proposal_uses_repo_paths_and_is_labelled():
    analysis = {"file_paths": ["src/checkout/Cart.tsx", "src/home.tsx"], "flag_usages": []}
    r = asyncio.run(ai.propose_integration(
        "Integrate a new checkout experience using Flagsmith. Keep the existing checkout as the default", analysis))
    assert r["source"] == "deterministic" and r["default_enabled"] is False
    assert r["flag_name"] == "checkout"
    assert [p["path"] for p in r["integration_points"]] == ["src/checkout/Cart.tsx"]


def test_proposal_fake_provider_good_and_bad():
    async def good(p):
        return ('{"flag_name":"new_checkout","default_enabled":false,'
                '"integration_points":[{"path":"a.py","reason":"r"}],"steps":["s"]}')

    async def enabled(p):
        return '{"flag_name":"new_checkout","default_enabled":true,"integration_points":[],"steps":[]}'

    assert asyncio.run(ai.propose_integration("checkout thing", None, call=good))["source"] == "ai"
    r = asyncio.run(ai.propose_integration("checkout thing", None, call=enabled))
    assert r["source"] == "deterministic" and r["fallback_reason"]


def test_propose_endpoint_creates_nothing_and_validates_length():
    as_user(USER_A)
    assert client.post("/api/integrate/propose", json={"description": "x"}).status_code == 422
    r = client.post("/api/integrate/propose", json={"description": "new checkout experience"})
    assert r.status_code == 200 and r.json()["source"] == "deterministic"
    assert r.json()["repo_scanned"] is False


def test_cleanup_pr_requires_confirm_and_selection_and_edits_no_code(monkeypatch):
    calls = []

    async def analyse(token, repo, branch, known=()):
        return {"files_scanned": 1, "flag_usages": [
            {"flag": "old_flag", "path": "a.py", "line": 3}, {"flag": "other", "path": "b.py", "line": 1}]}

    async def opener(token, repo, base, flag, usages):
        calls.append((repo, flag, usages))
        return {"pr_url": "https://example.invalid/pr/1", "branch": "flagpilot/cleanup-old_flag"}

    monkeypatch.setattr(gh, "analyse_repo", analyse)
    monkeypatch.setattr(gh, "open_cleanup_pr", opener)
    as_user(USER_A)
    client.post("/api/github/connect", json={"token": SECRET_TOKEN})
    assert client.post("/api/github/cleanup-pr", json={"flag": "old_flag", "confirm": True}).status_code == 409
    client.post("/api/github/select", json={"repo": "octo/app"})
    assert client.post("/api/github/cleanup-pr", json={"flag": "old_flag"}).status_code == 400
    assert calls == []
    r = client.post("/api/github/cleanup-pr", json={"flag": "old_flag", "confirm": True})
    assert r.status_code == 200 and "not AI" in r.json()["method"]
    assert calls[0][2] == [{"flag": "old_flag", "path": "a.py", "line": 3}]
    as_user(USER_B)
    assert client.post("/api/github/cleanup-pr", json={"flag": "x", "confirm": True}).status_code == 409


def test_cleanup_report_is_deterministic_text():
    t = gh.cleanup_report("f", [{"path": "a.py", "line": 2}])
    assert "a.py" in t and "No source code was modified" in t


def test_propose_patches_transform_is_deterministic_and_conservative():
    py = 'from flagsmith import Flagsmith\nfs = Flagsmith(environment_key="k")\nENABLE_NEW_UI = False\nDISABLE_X = True\n'
    out = gh.propose_patches({"a.py": py, "b.js": "const FLAG_Y = true", "c.py": "FLAG_Z = True\n"})
    assert len(out["patches"]) == 1
    p = out["patches"][0]
    assert 'is_feature_enabled("new_ui")' in p["new_text"] and "was False" in p["new_text"]
    assert "-ENABLE_NEW_UI = False" in p["diff"]
    reasons = {s["name"]: s["reason"] for s in out["skipped"]}
    assert set(reasons) == {"DISABLE_X", "FLAG_Y", "FLAG_Z"}
    assert "not AI" in out["method"]


def test_patch_pr_requires_confirm_and_never_calls_without_it(monkeypatch):
    calls = []

    async def prop(token, repo, branch):
        return {"patches": [{"path": "a.py", "new_text": "x", "diff": "d", "flags": ["f"]}], "skipped": [], "method": "deterministic transform (not AI)"}

    async def opener(token, repo, base, patches):
        calls.append(patches)
        return {"pr_url": "https://example.invalid/pr/2", "branch": "b"}

    monkeypatch.setattr(gh, "propose_repo_patches", prop)
    monkeypatch.setattr(gh, "open_patch_pr", opener)
    as_user(USER_A)
    client.post("/api/github/connect", json={"token": SECRET_TOKEN})
    client.post("/api/github/select", json={"repo": "octo/app"})
    assert client.post("/api/github/patch-pr", json={}).status_code == 400 and calls == []
    pv = client.post("/api/github/propose-patches").json()
    assert "new_text" not in pv["patches"][0] and calls == []
    assert client.post("/api/github/patch-pr", json={"confirm": True}).status_code == 200 and len(calls) == 1


def test_patched_python_parses_and_executes_with_a_stub_client():
    import ast, types
    py = 'from flagsmith import Flagsmith\nfs = Flagsmith(environment_key="k")\nENABLE_NEW_UI = False\n'
    new = gh.propose_patches({"a.py": py})["patches"][0]["new_text"]
    ast.parse(new)

    class Flags:
        def is_feature_enabled(self, n): return n == "new_ui"

    class Stub:
        def __init__(self, **k): pass
        def get_environment_flags(self): return Flags()

    mod = types.ModuleType("flagsmith"); mod.Flagsmith = Stub
    import sys; sys.modules["flagsmith"] = mod
    ns = {}
    exec(new, ns)
    assert ns["ENABLE_NEW_UI"] is True


def test_provider_payload_is_description_only_and_assess_never_calls_provider(monkeypatch):
    monkeypatch.setenv("FLAGPILOT_AI_PROVIDER_URL", "https://example.invalid/v1")
    monkeypatch.setenv("FLAGPILOT_AI_API_KEY", "k")
    seen = {}

    async def spy(payload):
        seen.update(payload)
        return '{"flag_name":"new_checkout","default_enabled":false,"integration_points":[],"steps":["a"]}'

    analysis = {"file_paths": ["secret/internal/path.py"], "flag_usages": []}
    r = asyncio.run(ai.propose_integration("new checkout", analysis, call=spy))
    assert r["source"] == "ai" and seen == {"description": "new checkout"}
    r2 = asyncio.run(ai.assess({"error_rate": 0.2, "threshold": 0.05}))
    assert r2["source"] == "deterministic"


def test_ai_integration_points_dropped_when_no_repo_scanned():
    async def inv(payload):
        return '{"flag_name":"new_x","default_enabled":false,"integration_points":[{"path":"src/made/up.js","reason":"r"}],"steps":["a"]}'
    r = asyncio.run(ai.propose_integration("new x", None, call=inv))
    assert r["source"] == "ai" and r["integration_points"] == []
