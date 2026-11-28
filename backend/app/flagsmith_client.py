"""Flagsmith Management API client (official REST API, token auth).

Rollout semantics: FlagPilot stages are real Flagsmith segment percentage splits.
Each flag gets a rollout segment (name: flagpilot-rollout-<flag>) with a single
PERCENTAGE_SPLIT condition on $.identity.identifier, plus a segment override
(enabled=true) on the feature. Approving a stage sets the segment percentage;
rollback disables the default state AND every segment override, so no identity
keeps the feature after a kill.
"""
import os
import httpx

BASE = os.environ.get("FLAGSMITH_API_BASE", "https://api.flagsmith.com/api/v1")
TOKEN = os.environ.get("FLAGSMITH_MGMT_TOKEN", "")
PROJECT_ID = int(os.environ.get("FLAGSMITH_PROJECT_ID", "56562"))
ENV_KEYS = {
    "development": os.environ.get("FLAGSMITH_DEV_ENV_KEY", "WyrW7djq2YKPNJFqUnPcfK"),
    "production": os.environ.get("FLAGSMITH_PROD_ENV_KEY", "RVwPV9ctiiSEbPhukaSYJY"),
}
ENV_IDS = {
    "development": int(os.environ.get("FLAGSMITH_DEV_ENV_ID", "120998")),
    "production": int(os.environ.get("FLAGSMITH_PROD_ENV_ID", "120999")),
}

ROLLOUT_SEGMENT_PREFIX = "flagpilot-rollout-"
# Blank property is rejected by the current API; the engine splits on the value
# this JSONPath resolves to, which is the per-identity identifier.
SPLIT_PROPERTY = "$.identity.identifier"


def rollout_segment_name(flag_name: str) -> str:
    return f"{ROLLOUT_SEGMENT_PREFIX}{flag_name}"


def _headers():
    return {"Authorization": f"Token {TOKEN}", "Content-Type": "application/json"}


async def list_features():
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(f"{BASE}/projects/{PROJECT_ID}/features/", headers=_headers())
        r.raise_for_status()
        data = r.json()
        return data if isinstance(data, list) else data.get("results", [])


async def create_feature(name: str, description: str = ""):
    """Single attempt. Creation is a write: callers reconcile by name after a
    timeout (find_feature) instead of blindly retrying, so a lost response
    never creates a duplicate or an orphan."""
    async with httpx.AsyncClient(timeout=httpx.Timeout(30, connect=20)) as c:
        r = await c.post(
            f"{BASE}/projects/{PROJECT_ID}/features/",
            headers=_headers(),
            json={"name": name, "description": description},
        )
    r.raise_for_status()
    return r.json()


async def find_feature(name: str):
    """Look a feature up by exact name; retries the read only."""
    last = None
    for _ in range(3):
        try:
            for f in await list_features():
                if f["name"] == name:
                    return f
            return None
        except (httpx.ConnectTimeout, httpx.ReadTimeout) as e:
            last = e
    raise last


async def get_feature_state(environment: str, feature_id: int):
    env_key = ENV_KEYS[environment]
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(
            f"{BASE}/environments/{env_key}/featurestates/",
            headers=_headers(),
            params={"feature": feature_id},
        )
        r.raise_for_status()
        data = r.json()
        results = data if isinstance(data, list) else data.get("results", [])
        return results[0] if results else None


async def get_effective_enabled(environment: str, feature_id: int):
    """True when the flag is on for anyone: default state or an enabled segment
    override in the newest live version. A rollout stage on a flag whose default
    is OFF is served only through its segment override, so the default state
    alone would wrongly read as 'disabled'."""
    env_id = ENV_IDS[environment]
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(f"{BASE}/environments/{env_id}/features/{feature_id}/versions/", headers=_headers())
        r.raise_for_status()
        d = r.json()
        vs = d if isinstance(d, list) else d.get("results", [])
        live = [v for v in vs if v.get("is_live")]
        if not live:
            fs = await get_feature_state(environment, feature_id)
            return bool(fs and fs.get("enabled"))
        v = max(live, key=lambda x: x.get("live_from") or "")
        r = await c.get(f"{BASE}/environments/{env_id}/features/{feature_id}/versions/{v['uuid']}/featurestates/", headers=_headers())
        r.raise_for_status()
        d = r.json()
        states = d if isinstance(d, list) else d.get("results", [])
        return any(s.get("enabled") and s.get("identity") is None for s in states)


async def _list_segments(client):
    r = await client.get(f"{BASE}/projects/{PROJECT_ID}/segments/", headers=_headers())
    r.raise_for_status()
    data = r.json()
    return data if isinstance(data, list) else data.get("results", [])


async def ensure_rollout_segment(client, flag_name: str, percentage: int):
    """Create the rollout segment for a flag, or update its split percentage."""
    name = rollout_segment_name(flag_name)
    segments = await _list_segments(client)
    existing = next((s for s in segments if s["name"] == name), None)
    condition = {
        "operator": "PERCENTAGE_SPLIT",
        "value": percentage,
        "property": SPLIT_PROPERTY,
    }
    if not existing:
        r = await client.post(
            f"{BASE}/projects/{PROJECT_ID}/segments/",
            headers=_headers(),
            json={
                "name": name,
                "description": f"FlagPilot staged rollout for {flag_name}",
                "project": PROJECT_ID,
                "rules": [{"type": "ANY", "rules": [], "conditions": [condition]}],
            },
        )
        r.raise_for_status()
        return r.json()["id"]
    rules = existing["rules"]
    # Rewrite the top-level rules with the current percentage, preserving ids.
    new_rules = [
        {
            "id": rule["id"],
            "type": rule["type"],
            "rules": [],
            "conditions": [
                {
                    "id": c["id"],
                    "operator": c["operator"],
                    "value": percentage,
                    "property": c["property"],
                }
                for c in rule["conditions"]
            ],
        }
        for rule in rules
    ]
    r = await client.put(
        f"{BASE}/projects/{PROJECT_ID}/segments/{existing['id']}/",
        headers=_headers(),
        json={
            "name": existing["name"],
            "description": existing.get("description") or "",
            "project": PROJECT_ID,
            "rules": new_rules,
        },
    )
    r.raise_for_status()
    return existing["id"]


async def _draft_version(client, environment: str, feature_id: int):
    env_id = ENV_IDS[environment]
    rv = await client.post(
        f"{BASE}/environments/{env_id}/features/{feature_id}/versions/",
        headers=_headers(),
        json={},
    )
    rv.raise_for_status()
    version_uuid = rv.json()["uuid"]
    rs = await client.get(
        f"{BASE}/environments/{env_id}/features/{feature_id}/versions/{version_uuid}/featurestates/",
        headers=_headers(),
    )
    rs.raise_for_status()
    states = rs.json()
    states = states if isinstance(states, list) else states.get("results", [])
    return env_id, version_uuid, states


async def _publish(client, environment: str, feature_id: int, version_uuid: str):
    env_id = ENV_IDS[environment]
    rpub = await client.post(
        f"{BASE}/environments/{env_id}/features/{feature_id}/versions/{version_uuid}/publish/",
        headers=_headers(),
    )
    rpub.raise_for_status()


def _fsv(state):
    return (state.get("feature_state_value") or {}).get("string_value") or ""


async def apply_rollout_percentage(environment: str, feature_id: int, flag_name: str, percentage: int):
    """Make a rollout stage real: segment at `percentage`% + enabled segment override.

    After this call, approximately `percentage`% of identities evaluating the flag
    receive enabled=true (deterministic per identity via Flagsmith hashing).
    """
    async with httpx.AsyncClient(timeout=15) as c:
        segment_id = await ensure_rollout_segment(c, flag_name, percentage)
        env_id, version_uuid, states = await _draft_version(c, environment, feature_id)
        override = next(
            (s for s in states if (s.get("feature_segment") or {}).get("segment") == segment_id),
            None,
        )
        if override is None:
            r = await c.post(
                f"{BASE}/environments/{env_id}/features/{feature_id}/versions/{version_uuid}/featurestates/",
                headers=_headers(),
                json={
                    "enabled": True,
                    "feature_state_value": {"string_value": "", "value_type": "unicode"},
                    "feature_segment": {"segment": segment_id},
                },
            )
            r.raise_for_status()
        elif not override["enabled"]:
            r = await c.patch(
                f"{BASE}/environments/{env_id}/features/{feature_id}/versions/{version_uuid}/featurestates/{override['id']}/",
                headers=_headers(),
                json={
                    "enabled": True,
                    "feature_state_value": {"string_value": _fsv(override), "value_type": "unicode"},
                },
            )
            r.raise_for_status()
        await _publish(c, environment, feature_id, version_uuid)
        return {"segment_id": segment_id, "percentage": percentage, "published": True}


async def disable_feature_everywhere(environment: str, feature_id: int):
    """Full kill: default state off and every segment override off, then publish."""
    async with httpx.AsyncClient(timeout=15) as c:
        env_id, version_uuid, states = await _draft_version(c, environment, feature_id)
        patched = 0
        for s in states:
            if s.get("identity") is not None:
                continue  # per-identity overrides are not ours to touch
            if s["enabled"]:
                r = await c.patch(
                    f"{BASE}/environments/{env_id}/features/{feature_id}/versions/{version_uuid}/featurestates/{s['id']}/",
                    headers=_headers(),
                    json={
                        "enabled": False,
                        "feature_state_value": {"string_value": _fsv(s), "value_type": "unicode"},
                    },
                )
                r.raise_for_status()
                patched += 1
        await _publish(c, environment, feature_id, version_uuid)
        return {"disabled_states": patched, "published": True, "enabled": False}


async def evaluate_identity(environment: str, identifier: str):
    """Client-side evaluation, exactly what an SDK in the sample app would see."""
    env_key = ENV_KEYS[environment]
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(
            f"{BASE}/identities/",
            params={"identifier": identifier},
            headers={"X-Environment-Key": env_key},
        )
        r.raise_for_status()
        return r.json()


async def sample_allocation(environment: str, feature_name: str, n: int = 200, prefix: str = "alloc-check"):
    """Evaluate n synthetic identities and return the observed on-percentage."""
    import asyncio

    env_key = ENV_KEYS[environment]
    sem = asyncio.Semaphore(20)

    async def one(client, i):
        async with sem:
            r = await client.get(
                f"{BASE}/identities/",
                params={"identifier": f"{prefix}-{i}"},
                headers={"X-Environment-Key": env_key},
            )
            r.raise_for_status()
            for f in r.json()["flags"]:
                if f["feature"]["name"] == feature_name:
                    return bool(f["enabled"])
            return False

    async with httpx.AsyncClient(timeout=20) as c:
        results = await asyncio.gather(*[one(c, i) for i in range(n)])
    on = sum(results)
    return {"n": n, "on": on, "observed_pct": round(100.0 * on / n, 1)}


# Legacy utility retained for simple flips; rollout stages use apply_rollout_percentage.
async def set_feature_enabled(environment: str, feature_id: int, enabled: bool):
    env_id = ENV_IDS[environment]
    async with httpx.AsyncClient(timeout=15) as c:
        _, version_uuid, states = await _draft_version(c, environment, feature_id)
        default_state = next(
            s for s in states if s.get("identity") is None and s.get("feature_segment") is None
        )
        rp = await c.patch(
            f"{BASE}/environments/{env_id}/features/{feature_id}/versions/{version_uuid}/featurestates/{default_state['id']}/",
            headers=_headers(),
            json={
                "enabled": enabled,
                "feature_state_value": {"string_value": _fsv(default_state), "value_type": "unicode"},
            },
        )
        rp.raise_for_status()
        await _publish(c, environment, feature_id, version_uuid)
        return {**rp.json(), "published": True}
