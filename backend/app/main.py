"""FlagPilot backend: AI release-engineering agent around Flagsmith.

AI proposes. Flagsmith controls. Monitoring verifies. Humans approve.
"""
import asyncio
import json
import os
import re
import random
import time

from fastapi import Depends, FastAPI, HTTPException, Request
import httpx
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import ai, auth, detection, flagsmith_client, github_integration as gh, store

app = FastAPI(title="FlagPilot", version="0.1.0")

# Demo app: the Next.js frontend is served from another origin.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# Owner (Supabase user sub) that pre-existing/shared Flagsmith flags are reserved
# to. Only this workspace can plan rollouts or rollbacks on them; arbitrary
# signups can only create and operate flags of their own.
ADMIN_OWNER = os.environ.get("FLAGPILOT_ADMIN_OWNER") or ("admin" if auth.AUTH_ENABLED else "dev")


async def _seed_flag_registry(feats=None):
    """Reserve every flag that already exists in the Flagsmith project to the
    admin owner, unless a user already owns it through FlagPilot."""
    try:
        feats = feats if feats is not None else await flagsmith_client.list_features()
        await asyncio.to_thread(store.seed_flag_owners, feats, ADMIN_OWNER)
    except Exception:
        pass  # seeding is best-effort; registry checks still enforce ownership


@app.on_event("startup")
async def _startup():
    # One Postgres connection is kept per worker thread, and the free pooler allows
    # 15 sessions. Cap the sync-endpoint threads so a burst of telemetry queues
    # instead of exhausting the pooler and returning 500s.
    import anyio.to_thread
    anyio.to_thread.current_default_thread_limiter().total_tokens = 8
    store.init()
    await _seed_flag_registry()


@app.get("/api/health")
def health():
    return {"ok": True, "ts": time.time()}


# ---- Flags (Ship) ----

@app.exception_handler(httpx.TimeoutException)
async def _upstream_timeout(request, exc):
    # JSON 502 (CORS middleware still decorates it) instead of a bare 500
    return JSONResponse({"detail": "Flagsmith did not respond in time, try again"}, status_code=502)


@app.get("/api/flags")
async def list_flags(user=Depends(auth.require_user)):
    """Live Flagsmith state for the flags the caller owns — never the whole project."""
    feats = await flagsmith_client.list_features()
    await _seed_flag_registry(feats)
    owned = {r["name"] for r in store.list_flag_records(user["sub"])}
    out = []
    for f in feats:
        if f["name"] in owned:
            # the operation marker is internal provenance, not user-facing text
            f = {**f, "description": re.sub(r"\s*\[flagpilot-op:[0-9a-f]+\]", "", f.get("description") or "")}
            out.append(f)
    return out


class NewFlag(BaseModel):
    name: str
    description: str = ""


def _op_marker(op_id):
    return f"[flagpilot-op:{op_id}]"


@app.post("/api/flags")
async def create_flag(body: NewFlag, user=Depends(auth.require_user)):
    """Create (or reconcile) a flag for the caller.

    Creation is a write against a shared upstream project, so ownership never
    rests on a name match alone:
    1. reserve pre-existing upstream flags to the admin owner,
    2. claim the name in the registry first (UNIQUE) with a durable operation id,
    3. the upstream feature is created with that operation id in its description;
       an upstream feature of the same name is adopted ONLY if it carries this
       claim's operation id (or is already the registered feature). Anything else
       is a name we did not write: 409, claim released, nothing adopted,
    4. after a timeout, look the name up and apply the same provenance test;
       the write is never retried blindly.
    """
    await _seed_flag_registry()
    rec = store.claim_flag(body.name, user["sub"])
    if not rec or rec["owner"] != user["sub"]:
        raise HTTPException(404, "flag not found")  # do not reveal another workspace's flag
    marker = _op_marker(rec.get("op_id") or "")

    def ours(feat):
        if not feat:
            return False
        if rec.get("feature_id") and feat.get("id") == rec["feature_id"]:
            return True
        return bool(rec.get("op_id")) and marker in (feat.get("description") or "")

    feat = await flagsmith_client.find_feature(body.name)
    created = False
    if feat and not ours(feat):
        store.release_claim(body.name, user["sub"])
        raise HTTPException(409, "a flag with this name already exists upstream and was not created by this workspace")
    if not feat:
        desc = f"{body.description} {marker}".strip()
        try:
            feat = await flagsmith_client.create_feature(body.name, desc)
            created = True
        except httpx.TimeoutException:
            feat = await flagsmith_client.find_feature(body.name)  # did the write land?
            if not feat:
                raise  # genuinely unknown: 502, claim stays pending, retry is safe
            if not ours(feat):
                store.release_claim(body.name, user["sub"])
                raise HTTPException(409, "a flag with this name already exists upstream and was not created by this workspace")
            created = True
    store.set_flag_feature_id(body.name, feat.get("id"), user["sub"])
    store.log_audit("integration-agent", "flag_created" if created else "flag_adopted",
                    {"name": body.name, "id": feat.get("id")}, owner=user["sub"])
    return feat


# ---- Rollout plans (Protect) ----

class RolloutRequest(BaseModel):
    flag: str
    feature_id: int
    environment: str = "production"
    stages: list[int] = [10, 25, 50, 100]


@app.post("/api/rollouts")
async def prepare_rollout(body: RolloutRequest, user=Depends(auth.require_user)):
    for st in body.stages:
        if not (0 < st <= 100):
            raise HTTPException(400, "stages must be 1-100")
    rec = store.flag_record(body.flag)
    if not rec:
        # Unknown to FlagPilot: if it exists in Flagsmith it is a shared flag,
        # reserved to the admin owner; otherwise it does not exist at all.
        await _seed_flag_registry()
        rec = store.flag_record(body.flag)
    if not rec or rec["owner"] != user["sub"]:
        raise HTTPException(404, "flag not found")
    for ex in store.list_plans(owner=user["sub"]):
        if ex["flag"] == body.flag and ex["environment"] == body.environment and ex["status"] in ("pending_approval", "active"):
            return ex   # idempotent: one open plan per flag and environment
    pid = store.save_plan(body.flag, rec.get("feature_id") or body.feature_id,
                          body.environment, body.stages, owner=user["sub"])
    store.log_audit("release-agent", "rollout_prepared", {"plan": pid, "flag": body.flag, "stages": body.stages}, owner=user["sub"])
    return store.get_plan(pid)


@app.get("/api/rollouts")
async def list_rollouts(user=Depends(auth.require_user)):
    plans = store.list_plans(owner=user["sub"])
    # Annotate each plan with the flag's live enabled state so the UI never
    # claims a plan is live when Flagsmith says the flag is off. One lookup
    # per distinct flag, best-effort: on failure the state is null (unknown)
    # and the UI must not claim either way.
    states = {}
    for p in plans:
        key = (p["environment"], p["feature_id"])
        if key not in states:
            try:
                states[key] = bool(await flagsmith_client.get_effective_enabled(p["environment"], p["feature_id"]))
            except Exception:
                states[key] = None
        p["flag_enabled_now"] = states[key]
    return plans


@app.post("/api/rollouts/{pid}/approve")
async def approve_rollout_stage(pid: int, expected_stage: int | None = None, user=Depends(auth.require_user)):
    """Human approval advances a rollout one stage. Every stage is real: the
    Flagsmith rollout segment is set to the stage percentage and the segment
    override is enabled, so ~N% of identities actually get the flag."""
    async with _plan_lock(pid):
        return await _approve_stage_locked(pid, user, expected_stage)


_PLAN_LOCKS: dict = {}


def _plan_lock(pid):
    import asyncio
    return _PLAN_LOCKS.setdefault(pid, asyncio.Lock())


async def _approve_stage_locked(pid, user, expected_stage):
    plan = store.get_plan(pid)
    if not plan or plan.get("owner") != user["sub"]:
        raise HTTPException(404, "plan not found")
    if plan["current_stage"] >= len(plan["stages"]):
        raise HTTPException(400, "rollout complete")
    if plan["status"] == "rolled_back":
        raise HTTPException(409, "plan was rolled back")
    if expected_stage is not None and expected_stage != plan["current_stage"]:
        raise HTTPException(409, "stage already advanced")
    stage_pct = plan["stages"][plan["current_stage"]]
    if not store.claim_stage(pid, plan["current_stage"]):
        raise HTTPException(409, "stage already advanced")
    try:
        result = await flagsmith_client.apply_rollout_percentage(
            plan["environment"], plan["feature_id"], plan["flag"], stage_pct
        )
    except Exception:
        store.update_plan(pid, current_stage=plan["current_stage"])   # release the claim
        raise
    store.update_plan(pid, current_stage=plan["current_stage"] + 1,
                      status="active" if plan["current_stage"] + 1 < len(plan["stages"]) else "complete")
    store.log_audit("human", "rollout_stage_approved",
                    {"plan": pid, "stage_pct": stage_pct, "segment_id": result["segment_id"],
                     "env": plan["environment"]}, owner=user["sub"])
    return store.get_plan(pid)


@app.post("/api/rollouts/{pid}/allocation-check")
async def allocation_check(pid: int, n: int = 200, user=Depends(auth.require_user)):
    """Proof a stage is real: evaluate n synthetic identities and report the
    observed on-percentage against the plan's current stage percentage."""
    plan = store.get_plan(pid)
    if not plan or plan.get("owner") != user["sub"]:
        raise HTTPException(404, "plan not found")
    if plan["current_stage"] == 0:
        raise HTTPException(400, "no stage approved yet")
    target = plan["stages"][plan["current_stage"] - 1]
    n = max(50, min(n, 2000))
    obs = await flagsmith_client.sample_allocation(
        plan["environment"], plan["flag"], n=n, prefix=f"alloccheck-p{pid}-s{plan['current_stage']}")
    result = {"plan": pid, "flag": plan["flag"], "target_pct": target, **obs}
    store.log_audit("system", "allocation_check", result, owner=user["sub"])
    return result


# ---- Telemetry + monitoring (Protect) ----

class TelemetryEvent(BaseModel):
    flag: str = Field(max_length=100)
    environment: str = Field(default="production", max_length=30)
    event: str = Field(max_length=60)
    meta: dict = {}


# Telemetry abuse limits. Unauthenticated writers share one small budget (they only
# ever land in the isolated 'public' scope); signed-in workspaces get their own.
_RATE = {"public": (120, 60.0), "user": (1200, 60.0)}
_hits: dict = {}
_MAX_META_BYTES = 2048


def _rate_ok(key, kind):
    limit, window = _RATE[kind]
    now = time.time()
    q = [t for t in _hits.get(key, []) if now - t < window]
    if len(q) >= limit:
        _hits[key] = q
        return False
    q.append(now)
    _hits[key] = q
    return True


_EVAL_MIN_GAP_S = 2.0
_LAST_EVAL: dict = {}


import hmac as _hmac, hashlib as _hashlib


_INGEST_TTL_S = 12 * 3600


def _ingest_sig(payload: str) -> str:
    secret = (os.environ.get("FLAGPILOT_SECRET_KEY") or "dev-only-secret").encode()
    return _hmac.new(secret, b"ingest:" + payload.encode(), _hashlib.sha256).hexdigest()[:32]


def parse_ingest_key(key: str):
    """Returns (owner, flag) for a valid, unexpired key, else None. The key is bound to
    one owner and one flag and expires after 12 hours; it can only write telemetry."""
    try:
        payload, sig = key.removeprefix("fpk_").rsplit(".", 1)
        sub, flag, exp = payload.split("|")
        if not _hmac.compare_digest(sig, _ingest_sig(payload)) or float(exp) < time.time():
            return None
    except Exception:
        return None
    return sub, flag


class IngestKeyReq(BaseModel):
    flag: str


@app.post("/api/ingest-key")
def ingest_key(body: IngestKeyReq, user=Depends(auth.require_user)):
    rec = store.flag_record(body.flag)
    if not rec or rec["owner"] != user["sub"]:
        raise HTTPException(404, "flag not found")
    exp = int(time.time()) + _INGEST_TTL_S
    payload = f"{user['sub']}|{body.flag}|{exp}"
    return {"ingest_key": f"fpk_{payload}.{_ingest_sig(payload)}", "flag": body.flag, "expires_at": exp,
            "scope": "telemetry write only, for this flag in this workspace"}


@app.post("/api/telemetry")
def ingest(ev: TelemetryEvent, request: Request, user=Depends(auth.optional_user)):
    """App telemetry. A valid bearer token scopes the events (and any incidents they
    trip) to that workspace; unauthenticated events land in the shared 'public' scope."""
    owner = user["sub"] if user else "public"
    ik = request.headers.get("x-flagpilot-ingest-key")
    if ik and not user:
        parsed = parse_ingest_key(ik)
        if not parsed or parsed[1] != ev.flag:
            raise HTTPException(401, "invalid, expired or wrong-flag ingest key")
        owner = parsed[0]
    user = user or ({"sub": owner} if owner != "public" else None)
    if len(json.dumps(ev.meta, default=str)) > _MAX_META_BYTES:
        raise HTTPException(413, "telemetry meta too large")
    if not _rate_ok(owner, "user" if user else "public"):
        raise HTTPException(429, "telemetry rate limit exceeded")
    if _ASYNC_INGEST:
        # Remote free-tier Postgres costs ~0.3-0.9s per query round trip. Accept
        # immediately and write in small batches (one connection use per batch).
        _INGEST_Q.put((ev.flag, ev.environment, owner, ev.event, ev.meta))
        return {"accepted": True, "queued": True, "breaches": []}
    store.add_event(ev.flag, ev.environment, ev.event, ev.meta, owner=owner)
    # Evaluate at most once per _EVAL_MIN_GAP_S per flag/owner: each evaluation costs
    # several remote-DB queries, and detection windows are 300s.
    key = (ev.flag, ev.environment, owner)
    now = time.time()
    breaches = []
    if now - _LAST_EVAL.get(key, 0.0) >= _EVAL_MIN_GAP_S:
        _LAST_EVAL[key] = now
        breaches = detection.evaluate(ev.flag, ev.environment, owner=owner)
    return {"accepted": True, "breaches": [
        {"incident_id": iid, "metric": m, "baseline": b, "observed": o} for _, m, b, o, iid in breaches
    ]}


import queue as _queue
import threading as _threading
_ASYNC_INGEST = os.environ.get("FLAGPILOT_ASYNC_INGEST") == "1"
_INGEST_Q: "_queue.Queue" = _queue.Queue(maxsize=5000)
INGEST_STATS = {"written": 0, "failed": 0}


def _ingest_worker():
    while True:
        batch = [_INGEST_Q.get()]
        time.sleep(0.5)
        while len(batch) < 500:
            try:
                batch.append(_INGEST_Q.get_nowait())
            except _queue.Empty:
                break
        groups = {}
        for flag, env, owner, event, meta in batch:
            groups.setdefault((flag, env, owner), []).append((event, meta or {}))
        for (flag, env, owner), evs in groups.items():
            try:
                store.add_events_bulk(flag, env, evs, owner=owner)
                INGEST_STATS["written"] += len(evs)
                detection.evaluate(flag, env, owner=owner)
            except Exception as e:  # observable, never silent
                INGEST_STATS["failed"] += len(evs)
                print(f"ingest batch failed ({len(evs)} events): {type(e).__name__}", flush=True)


if _ASYNC_INGEST:
    _threading.Thread(target=_ingest_worker, daemon=True).start()


@app.get("/api/ingest-stats")
def ingest_stats():
    return {"async": _ASYNC_INGEST, "queued": _INGEST_Q.qsize(), **INGEST_STATS}


@app.get("/api/metrics")
def metrics(flag: str, environment: str = "production", user=Depends(auth.require_user)):
    return {"flag": flag, "environment": environment,
            "counts": store.recent_events(flag, environment, owner=user["sub"]),
            "exposed_counts": store.recent_events_exposed(flag, environment, owner=user["sub"])}


class SimulateRequest(BaseModel):
    flag: str
    environment: str = "production"
    scenario: str = "normal"  # normal | failing
    count: int = 100


@app.post("/api/simulate/traffic")
def simulate(body: SimulateRequest, user=Depends(auth.require_user)):
    """Simulated application telemetry, clearly labelled. Allowed by the hackathon
    brief; used to demonstrate monitoring without real users."""
    fail_rate = 0.02 if body.scenario == "normal" else 0.14
    events = []
    for _ in range(body.count):
        events.append(("checkout_attempt", {"simulated": True}))
        if random.random() < fail_rate:
            events.append(("checkout_failed", {"simulated": True}))
        events.append(("payment_attempt", {"simulated": True}))
        if random.random() < fail_rate:
            events.append(("payment_failed", {"simulated": True}))
    store.add_events_bulk(body.flag, body.environment, events, owner=user["sub"])
    breaches = detection.evaluate(body.flag, body.environment, owner=user["sub"])
    store.log_audit("system", "traffic_simulated",
                    {"flag": body.flag, "scenario": body.scenario, "count": body.count}, owner=user["sub"])
    return {"simulated": True, "scenario": body.scenario, "events": body.count * 4,
            "breaches": [{"incident_id": iid, "metric": m, "observed": o} for _, m, _, o, iid in breaches]}


# ---- Incidents + human-approved rollback (Protect) ----

@app.get("/api/incidents")
def incidents(user=Depends(auth.require_user)):
    return store.list_incidents(owner=user["sub"])


@app.post("/api/incidents/{iid}/approve-rollback")
async def approve_rollback(iid: int, user=Depends(auth.require_user)):
    """The demo moment: human approves, FlagPilot disables the flag through Flagsmith."""
    inc = store.get_incident(iid)
    if not inc or inc.get("owner") != user["sub"]:
        raise HTTPException(404, "incident not found")
    if inc["status"] != "awaiting_approval":
        raise HTTPException(400, f"incident already {inc['status']}")
    flags = await flagsmith_client.list_features()
    feat = next((f for f in flags if f["name"] == inc["flag"]), None)
    if not feat:
        raise HTTPException(404, f"flag {inc['flag']} not found in Flagsmith")
    result = await flagsmith_client.disable_feature_everywhere(inc["environment"], feat["id"])
    store.resolve_incident(iid, "rolled_back", f"flag disabled for all identities in {inc['environment']} after human approval")
    plan_ids = store.mark_plans_rolled_back(inc["flag"], inc["environment"], user["sub"])
    store.log_audit("human", "rollback_approved_executed",
                    {"incident": iid, "flag": inc["flag"], "env": inc["environment"],
                     "plans_rolled_back": plan_ids,
                     "disabled_states": result.get("disabled_states")}, owner=user["sub"])
    return {"incident": store.get_incident(iid),
            "flagsmith": {"feature_id": feat["id"], "enabled": result.get("enabled"),
                          "disabled_states": result.get("disabled_states")}}


@app.post("/api/incidents/{iid}/reject")
def reject_rollback(iid: int, user=Depends(auth.require_user)):
    inc = store.get_incident(iid)
    if not inc or inc.get("owner") != user["sub"]:
        raise HTTPException(404, "incident not found")
    store.resolve_incident(iid, "rejected", "human rejected rollback recommendation")
    store.log_audit("human", "rollback_rejected", {"incident": iid}, owner=user["sub"])
    return store.get_incident(iid)


# ---- Audit log ----

@app.get("/api/audit")
def audit(user=Depends(auth.require_user)):
    c = store._conn()
    rows = [dict(r) for r in c.execute(
        "SELECT * FROM audit_log WHERE owner=? ORDER BY id DESC LIMIT 100", (user["sub"],))]
    c.close()
    return rows


# ---- GitHub (end-user, token-based) and AI status ---------------------------
class GhConnect(BaseModel):
    token: str


class GhSelect(BaseModel):
    repo: str
    branch: str = "main"


def _gh_token(user):
    if not gh.available():
        raise HTTPException(503, "GitHub connections are not enabled on this deployment")
    rec = store.gh_get(user["sub"])
    if not rec:
        raise HTTPException(409, "connect GitHub first")
    return rec, gh.decrypt(rec["token_enc"])


@app.get("/api/github/status")
async def github_status(user=Depends(auth.require_user)):
    rec = store.gh_get(user["sub"])
    return {"enabled": gh.available(), "connected": bool(rec),
            "login": rec["login"] if rec else None, "repo": rec["repo"] if rec else None,
            "branch": rec["branch"] if rec else None,
            "mode": "personal access token (no OAuth app configured)"}


@app.post("/api/github/connect")
async def github_connect(body: GhConnect, user=Depends(auth.require_user)):
    if not gh.available():
        raise HTTPException(503, "GitHub connections are not enabled on this deployment")
    try:
        who = await gh.verify_token(body.token.strip())
    except PermissionError:
        raise HTTPException(400, "GitHub rejected this token")
    store.gh_save(user["sub"], who["login"], gh.encrypt(body.token.strip()))
    store.log_audit("user", "github_connected", {"login": who["login"]}, owner=user["sub"])
    return {"connected": True, "login": who["login"]}


@app.delete("/api/github/connect")
async def github_disconnect(user=Depends(auth.require_user)):
    store.gh_delete(user["sub"])
    return {"connected": False}


@app.get("/api/github/repos")
async def github_repos(user=Depends(auth.require_user)):
    _, tok = _gh_token(user)
    return await gh.list_repos(tok)


@app.post("/api/github/select")
async def github_select(body: GhSelect, user=Depends(auth.require_user)):
    _, tok = _gh_token(user)
    allowed = {r["full_name"] for r in await gh.list_repos(tok)}
    if body.repo not in allowed:
        raise HTTPException(404, "repository not accessible with your token")
    store.gh_select(user["sub"], body.repo, body.branch)
    return {"repo": body.repo, "branch": body.branch}


@app.post("/api/github/analyse")
async def github_analyse(user=Depends(auth.require_user)):
    rec, tok = _gh_token(user)
    if not rec["repo"]:
        raise HTTPException(409, "select a repository first")
    flags = [f["name"] for f in store.list_flag_records(user["sub"])]
    res = await gh.analyse_repo(tok, rec["repo"], rec["branch"] or "main", flags)
    store.log_audit("integration-agent", "repo_analysed", {"repo": rec["repo"], "files": res["files_scanned"]}, owner=user["sub"])
    return res


class CleanupIn(BaseModel):
    flag: str = Field(min_length=1, max_length=100)
    confirm: bool = False


@app.post("/api/github/cleanup-pr")
async def github_cleanup_pr(body: CleanupIn, user=Depends(auth.require_user)):
    """Opens a PR in the user's selected repo adding a usage checklist. Needs confirm=true; edits no code."""
    if not body.confirm:
        raise HTTPException(400, "confirm=true required: this opens a pull request in your repository")
    rec, tok = _gh_token(user)
    if not rec["repo"]:
        raise HTTPException(409, "select a repository first")
    base = rec["branch"] or "main"
    res = await gh.analyse_repo(tok, rec["repo"], base, [])
    usages = [u for u in res["flag_usages"] if u["flag"] == body.flag]
    try:
        out = await gh.open_cleanup_pr(tok, rec["repo"], base, body.flag, usages)
    except ValueError as e:
        raise HTTPException(409, str(e))
    store.log_audit("user", "cleanup_pr_opened", {"repo": rec["repo"], "flag": body.flag, "pr": out["pr_url"]}, owner=user["sub"])
    return {**out, "method": "deterministic checklist (not AI); no code edited"}


class PatchIn(BaseModel):
    confirm: bool = False


@app.post("/api/github/propose-patches")
async def github_propose_patches(user=Depends(auth.require_user)):
    """Preview only: diffs of the deterministic code modification. Changes nothing."""
    rec, tok = _gh_token(user)
    if not rec["repo"]:
        raise HTTPException(409, "select a repository first")
    res = await gh.propose_repo_patches(tok, rec["repo"], rec["branch"] or "main")
    return {**res, "patches": [{k: v for k, v in p.items() if k != "new_text"} for p in res["patches"]]}


@app.post("/api/github/patch-pr")
async def github_patch_pr(body: PatchIn, user=Depends(auth.require_user)):
    if not body.confirm:
        raise HTTPException(400, "confirm=true required: this opens a pull request that modifies code")
    rec, tok = _gh_token(user)
    if not rec["repo"]:
        raise HTTPException(409, "select a repository first")
    res = await gh.propose_repo_patches(tok, rec["repo"], rec["branch"] or "main")
    if not res["patches"]:
        raise HTTPException(422, "no safely patchable hardcoded flags found")
    try:
        out = await gh.open_patch_pr(tok, rec["repo"], rec["branch"] or "main", res["patches"])
    except ValueError as e:
        raise HTTPException(409, str(e))
    store.log_audit("user", "patch_pr_opened", {"repo": rec["repo"], "files": [p["path"] for p in res["patches"]], "pr": out["pr_url"]}, owner=user["sub"])
    return {**out, "method": res["method"]}


@app.get("/api/ai/status")
async def ai_status(user=Depends(auth.require_user)):
    return {"provider_connected": ai.configured(),
            "mode": "ai" if ai.configured() else "deterministic only (no AI provider connected)",
            "sent_to_provider": "the feature description you type, nothing else (no repo paths, code or credentials)",
            "provider_privacy": "Free-tier Gemini: Google may use inputs and outputs to improve its products and human reviewers may read them. Do not enter confidential information."}


class AssessIn(BaseModel):
    error_rate: float
    threshold: float = 0.05


@app.post("/api/ai/assess")
async def ai_assess(body: AssessIn, user=Depends(auth.require_user)):
    return await ai.assess(body.model_dump())


class IntegrateIn(BaseModel):
    description: str


@app.post("/api/integrate/propose")
async def integrate_propose(body: IntegrateIn, user=Depends(auth.require_user)):
    """Describe a feature -> structured flag/integration proposal. Creates nothing;
    the user reviews it and creates the flag through POST /api/flags."""
    desc = body.description.strip()
    if not 5 <= len(desc) <= 500:
        raise HTTPException(422, "describe the feature in 5-500 characters")
    analysis, scanned = None, False
    rec = store.gh_get(user["sub"])
    if rec and rec["repo"] and gh.available():
        try:
            analysis = await gh.analyse_repo(gh.decrypt(rec["token_enc"]), rec["repo"], rec["branch"] or "main",
                                             [f["name"] for f in store.list_flag_records(user["sub"])])
            scanned = True
        except Exception:
            analysis = None
    out = await ai.propose_integration(desc, analysis)
    out["repo_scanned"] = scanned
    out["note"] = "Proposal only. Nothing was created or changed in your repository."
    return out
