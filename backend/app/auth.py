"""Supabase Auth verification.

When SUPABASE_AUTH_URL + SUPABASE_PUBLISHABLE_KEY are set, API endpoints
require a valid user session (Authorization: Bearer <access_token>). The token
is verified against the Auth API's /auth/v1/user endpoint; the publishable key
suffices because it only ever validates the caller's own token. When unset
(local dev), requests pass through as the "dev" workspace.

Authentication is not authorization: every workspace object (rollout plan,
incident, telemetry batch, audit row) is stamped with the caller's Supabase
user id (`sub`), and all reads and mutations are scoped to it.
"""
import os

import httpx
from fastapi import HTTPException, Request

AUTH_URL = os.environ.get("SUPABASE_AUTH_URL", "")  # e.g. https://<ref>.supabase.co
PUBLISHABLE_KEY = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "")

AUTH_ENABLED = bool(AUTH_URL and PUBLISHABLE_KEY)

_DEV = {"sub": "dev", "email": "dev@local"}


def _bearer_token(request: Request):
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        return None
    return header.split(None, 1)[1]


async def _verify(token: str) -> dict:
    async with httpx.AsyncClient(timeout=10) as c:
        r = await c.get(
            f"{AUTH_URL}/auth/v1/user",
            headers={"apikey": PUBLISHABLE_KEY, "Authorization": f"Bearer {token}"},
        )
    if r.status_code != 200:
        raise HTTPException(401, "invalid or expired session")
    data = r.json()
    return {"sub": data.get("id"), "email": data.get("email") or data.get("id")}


async def require_user(request: Request) -> dict:
    """Caller identity {sub, email}. 401 when auth is enabled and the token is missing/invalid."""
    if not AUTH_ENABLED:
        return _DEV
    token = _bearer_token(request)
    if token is None:
        raise HTTPException(401, "missing bearer token")
    return await _verify(token)


async def optional_user(request: Request):
    """Caller identity when a valid bearer token is present, else None. Never raises."""
    if not AUTH_ENABLED:
        return _DEV
    token = _bearer_token(request)
    if token is None:
        return None
    try:
        return await _verify(token)
    except HTTPException:
        return None
