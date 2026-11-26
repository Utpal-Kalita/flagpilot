"""FlagPilot backend: AI release-engineering agent around Flagsmith.

AI proposes. Flagsmith controls. Monitoring verifies. Humans approve.
"""
import random
import time

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from . import auth, detection, flagsmith_client, store

app = FastAPI(title="FlagPilot", version="0.1.0")

# Demo app: the Next.js frontend is served from another origin.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def _startup():
    store.init()


@app.get("/api/health")
def health():
    return {"ok": True, "ts": time.time()}


# ---- Flags (Ship) ----

@app.get("/api/flags")
async def list_flags():
    return await flagsmith_client.list_features()


class NewFlag(BaseModel):
    name: str
    description: str = ""


@app.post("/api/flags")
async def create_flag(body: NewFlag, user=Depends(auth.require_user)):
    feat = await flagsmith_client.create_feature(body.name, body.description)
    store.log_audit("integration-agent", "flag_created", {"name": body.name, "id": feat.get("id")}, owner=user["sub"])
    return feat


# ---- Rollout plans (Protect) ----

class RolloutRequest(BaseModel):
    flag: str
    feature_id: int
    environment: str = "production"
    stages: list[int] = [10, 25, 50, 100]


@app.post("/api/rollouts")
def prepare_rollout(body: RolloutRequest, user=Depends(auth.require_user)):
    for st in body.stages:
        if not (0 < st <= 100):
            raise HTTPException(400, "stages must be 1-100")
    claimed_by = store.flag_owner(body.flag, body.environment)
    if claimed_by and claimed_by != user["sub"]:
        raise HTTPException(409, "flag already has a rollout owner; create your own flag")
    pid = store.save_plan(body.flag, body.feature_id, body.environment, body.stages, owner=user["sub"])
    store.log_audit("release-agent", "rollout_prepared", {"plan": pid, "flag": body.flag, "stages": body.stages}, owner=user["sub"])
    return store.get_plan(pid)


@app.get("/api/rollouts")
def list_rollouts(user=Depends(auth.require_user)):
    return store.list_plans(owner=user["sub"])


@app.post("/api/rollouts/{pid}/approve")
async def approve_rollout_stage(pid: int, user=Depends(auth.require_user)):
    """Human approval advances a rollout one stage. Every stage is real: the
    Flagsmith rollout segment is set to the stage percentage and the segment
    override is enabled, so ~N% of identities actually get the flag."""
    plan = store.get_plan(pid)
    if not plan or plan.get("owner") != user["sub"]:
        raise HTTPException(404, "plan not found")
    if plan["current_stage"] >= len(plan["stages"]):
        raise HTTPException(400, "rollout complete")
    stage_pct = plan["stages"][plan["current_stage"]]
    result = await flagsmith_client.apply_rollout_percentage(
        plan["environment"], plan["feature_id"], plan["flag"], stage_pct
    )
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
    flag: str
    environment: str = "production"
    event: str
    meta: dict = {}


@app.post("/api/telemetry")
def ingest(ev: TelemetryEvent, user=Depends(auth.optional_user)):
    """App telemetry. A valid bearer token scopes the events (and any incidents they
    trip) to that workspace; unauthenticated events land in the shared 'public' scope."""
    owner = user["sub"] if user else "public"
    store.add_event(ev.flag, ev.environment, ev.event, ev.meta, owner=owner)
    breaches = detection.evaluate(ev.flag, ev.environment, owner=owner)
    return {"accepted": True, "breaches": [
        {"incident_id": iid, "metric": m, "baseline": b, "observed": o} for _, m, b, o, iid in breaches
    ]}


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
    store.log_audit("human", "rollback_approved_executed",
                    {"incident": iid, "flag": inc["flag"], "env": inc["environment"],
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
