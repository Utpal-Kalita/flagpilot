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
    if call is None and not configured():
        return {**deterministic(summary), "source": "deterministic",
                "fallback_reason": "no AI provider connected"}
    try:
        res = parse(await (call or _call_provider)(summary))
        return {**res, "source": "ai"}
    except (AIError, httpx.HTTPError, KeyError, IndexError, TypeError, OSError) as e:
        return {**deterministic(summary), "source": "deterministic",
                "fallback_reason": f"AI call failed validation or transport: {type(e).__name__}"}
