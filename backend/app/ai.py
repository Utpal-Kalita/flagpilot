"""Runtime AI adapter: provider-agnostic, structured output, validated.

Status today: NO provider is connected, so every result comes from the
deterministic fallback and is labelled source="deterministic". No project data
leaves the process unless FLAGPILOT_AI_PROVIDER_URL (an OpenAI-compatible
chat-completions endpoint) AND FLAGPILOT_AI_API_KEY are both set by the operator.
"""
import json
import os

import httpx

RISK = {"low", "medium", "high"}
DECISIONS = {"proceed", "hold", "rollback"}


class AIError(Exception):
    pass


def configured():
    return bool(os.environ.get("FLAGPILOT_AI_PROVIDER_URL") and os.environ.get("FLAGPILOT_AI_API_KEY"))


def validate(obj):
    """Strict schema: {decision, risk, rationale}. Raises AIError otherwise."""
    if not isinstance(obj, dict):
        raise AIError("not an object")
    if obj.get("decision") not in DECISIONS:
        raise AIError("bad decision")
    if obj.get("risk") not in RISK:
        raise AIError("bad risk")
    r = obj.get("rationale")
    if not isinstance(r, str) or not r.strip() or len(r) > 600:
        raise AIError("bad rationale")
    return {"decision": obj["decision"], "risk": obj["risk"], "rationale": r.strip()}


def parse(text):
    try:
        return validate(json.loads(text))
    except (ValueError, TypeError) as e:
        raise AIError(f"unparseable model output: {e}")


def deterministic(summary):
    err = summary.get("error_rate", 0)
    thr = summary.get("threshold", 0.05)
    if err > thr:
        return {"decision": "rollback", "risk": "high",
                "rationale": f"Error rate {err:.1%} exceeds threshold {thr:.1%}."}
    return {"decision": "proceed", "risk": "low",
            "rationale": f"Error rate {err:.1%} is within threshold {thr:.1%}."}


async def _call_provider(summary):
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(
            os.environ["FLAGPILOT_AI_PROVIDER_URL"],
            headers={"Authorization": f"Bearer {os.environ['FLAGPILOT_AI_API_KEY']}"},
            json={"model": os.environ.get("FLAGPILOT_AI_MODEL", ""),
                  "response_format": {"type": "json_object"},
                  "messages": [
                      {"role": "system", "content": "Reply ONLY with JSON {decision: proceed|hold|rollback, risk: low|medium|high, rationale: string<=600}."},
                      {"role": "user", "content": json.dumps(summary)}]})
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"]


async def assess(summary, call=None):
    """Returns {decision,risk,rationale,source,fallback_reason?}. Never raises."""
    if call is None:
        # Not approved for the runtime provider: only feature descriptions may be sent.
        return {**deterministic(summary), "source": "deterministic",
                "fallback_reason": "incident assessment is rule-based; AI is limited to feature proposals"}
    try:
        res = parse(await (call or _call_provider)(summary))
        return {**res, "source": "ai"}
    except (AIError, httpx.HTTPError, KeyError, IndexError, TypeError, OSError) as e:
        return {**deterministic(summary), "source": "deterministic",
                "fallback_reason": f"AI call failed validation or transport: {type(e).__name__}"}


# ---- Feature-integration proposal -------------------------------------------
import re as _re

_STOP = {"a", "an", "the", "new", "using", "with", "keep", "existing", "default", "as", "integrate",
         "flagsmith", "and", "to", "for", "of", "in", "on", "add", "build", "feature", "experience"}


def _words(text):
    return [w for w in _re.findall(r"[a-z0-9]+", text.lower()) if w not in _STOP and len(w) > 2]


def validate_proposal(obj):
    """Strict schema for an integration proposal. Raises AIError."""
    if not isinstance(obj, dict):
        raise AIError("not an object")
    name = obj.get("flag_name")
    if not isinstance(name, str) or not _re.fullmatch(r"[a-z][a-z0-9_]{2,60}", name):
        raise AIError("bad flag_name")
    if obj.get("default_enabled") is not False:
        raise AIError("default_enabled must be false (existing behaviour stays default)")
    pts = obj.get("integration_points")
    if not isinstance(pts, list) or len(pts) > 20:
        raise AIError("bad integration_points")
    clean = []
    for p in pts:
        if not (isinstance(p, dict) and isinstance(p.get("path"), str) and isinstance(p.get("reason"), str)):
            raise AIError("bad integration point")
        clean.append({"path": p["path"][:300], "reason": p["reason"][:300]})
    steps = obj.get("steps")
    if not isinstance(steps, list) or not all(isinstance(x, str) for x in steps) or len(steps) > 12:
        raise AIError("bad steps")
    return {"flag_name": name, "default_enabled": False, "integration_points": clean, "steps": steps}


def deterministic_proposal(description, analysis):
    words = list(dict.fromkeys(_words(description)))  # de-duplicate, keep order
    name = "_".join(words[:4]) or "new_feature"
    name = _re.sub(r"[^a-z0-9_]", "", name)
    if not name or not name[0].isalpha():
        name = "ff_" + name
    paths = (analysis or {}).get("file_paths", [])
    hits = [p for p in paths if any(w in p.lower() for w in words)][:10]
    pts = [{"path": p, "reason": "file path matches the feature description"} for p in hits]
    for u in (analysis or {}).get("flag_usages", [])[:5]:
        pts.append({"path": u["path"], "reason": f"existing flag check `{u['flag']}` shows the project's flag pattern"})
    steps = [f"Create flag `{name}` in Flagsmith, disabled by default.",
             "Wrap the new code path in a flag check; the existing behaviour stays the default branch.",
             "Roll out in stages with monitoring and approval."]
    return validate_proposal({"flag_name": name, "default_enabled": False,
                              "integration_points": pts, "steps": steps})


async def _call_provider_proposal(payload):
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(
            os.environ["FLAGPILOT_AI_PROVIDER_URL"],
            headers={"Authorization": f"Bearer {os.environ['FLAGPILOT_AI_API_KEY']}"},
            json={"model": os.environ.get("FLAGPILOT_AI_MODEL", ""),
                  "response_format": {"type": "json_object"},
                  "messages": [
                      {"role": "system", "content": "Reply ONLY with JSON {flag_name: snake_case, default_enabled: false, integration_points: [{path, reason}], steps: [string]}."},
                      {"role": "user", "content": json.dumps(payload)}]})
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"]


async def propose_integration(description, analysis, call=None):
    """Never raises. source='ai' only when a provider returned schema-valid JSON."""
    if call is None and not configured():
        return {**deterministic_proposal(description, analysis), "source": "deterministic",
                "fallback_reason": "no AI provider connected"}
    try:
        # Approved scope: the typed feature description ONLY. No repo paths, code or credentials.
        raw = await (call or _call_provider_proposal)({"description": description})
        try:
            res = validate_proposal(json.loads(raw))
        except ValueError as e:
            raise AIError(str(e))
        # The model never sees repo paths (approved scope), so any paths it names are invented.
        # Use only the rule-based, repo-derived integration points (empty when no repo was scanned).
        res = {**res, "integration_points": deterministic_proposal(description, analysis)["integration_points"]}
        return {**res, "source": "ai"}
    except (AIError, httpx.HTTPError, KeyError, IndexError, TypeError, OSError) as e:
        return {**deterministic_proposal(description, analysis), "source": "deterministic",
                "fallback_reason": f"AI call failed validation or transport: {type(e).__name__}"}
