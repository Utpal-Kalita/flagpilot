"""End-user GitHub integration (token-based).

Honest scope: there is no GitHub OAuth App behind FlagPilot. A user connects by
pasting their OWN fine-grained personal access token; the backend verifies it
against GitHub, stores it encrypted (Fernet, key from FLAGPILOT_SECRET_KEY) under
the caller's id only, and never returns or logs it. Analysis is deterministic
pattern scanning, not AI.
"""
import base64
import os
import re

import httpx
from cryptography.fernet import Fernet, InvalidToken

API = "https://api.github.com"
_MAX_FILES = 200
_MAX_BYTES = 200_000
_CODE_EXT = (".py", ".js", ".jsx", ".ts", ".tsx", ".go", ".java", ".rb", ".php", ".cs")

_SDK_PATTERNS = {
    "flagsmith": re.compile(r"flagsmith", re.I),
    "launchdarkly": re.compile(r"launchdarkly|ldclient", re.I),
    "unleash": re.compile(r"unleash", re.I),
}
_FLAG_CALL = re.compile(
    r"""(?:is_feature_enabled|isFeatureEnabled|has_feature|hasFeature|get_feature_value|getValue|variation|is_enabled|isEnabled)\(\s*['"]([A-Za-z0-9_.\-]+)['"]""")
_HARDCODED = re.compile(
    r"""\b((?:ENABLE|DISABLE|FEATURE|FF|FLAG)_[A-Z0-9_]+)\s*(?::\s*\w+\s*)?=\s*(True|False|true|false)\b""")


def _fernet():
    key = os.environ.get("FLAGPILOT_SECRET_KEY", "")
    if not key:
        raise RuntimeError("FLAGPILOT_SECRET_KEY is not set; GitHub connections are disabled")
    return Fernet(key.encode())


def available():
    return bool(os.environ.get("FLAGPILOT_SECRET_KEY"))


def encrypt(token: str) -> str:
    return _fernet().encrypt(token.encode()).decode()


def decrypt(blob: str) -> str:
    try:
        return _fernet().decrypt(blob.encode()).decode()
    except InvalidToken:
        raise RuntimeError("stored token cannot be decrypted")


def _h(token):
    return {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28"}


async def verify_token(token):
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(f"{API}/user", headers=_h(token))
    if r.status_code == 401:
        raise PermissionError("GitHub rejected this token")
    r.raise_for_status()
    return {"login": r.json()["login"]}


async def list_repos(token):
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.get(f"{API}/user/repos", headers=_h(token),
                        params={"per_page": 50, "sort": "pushed"})
    r.raise_for_status()
    return [{"full_name": x["full_name"], "private": x["private"],
             "default_branch": x["default_branch"]} for x in r.json()]


async def fetch_tree(token, repo, branch):
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.get(f"{API}/repos/{repo}/git/trees/{branch}", headers=_h(token),
                        params={"recursive": "1"})
    r.raise_for_status()
    return [t["path"] for t in r.json().get("tree", []) if t["type"] == "blob"]


async def fetch_file(token, repo, path, ref):
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.get(f"{API}/repos/{repo}/contents/{path}", headers=_h(token), params={"ref": ref})
    r.raise_for_status()
    j = r.json()
    if j.get("size", 0) > _MAX_BYTES or j.get("encoding") != "base64":
        return ""
    return base64.b64decode(j["content"]).decode("utf-8", "replace")


def analyse_source(files: dict, known_flags=()):
    """Pure function: {path: text} -> findings. Deterministic, no network."""
    sdks, usages, hardcoded = set(), [], []
    for path, text in files.items():
        for sdk, pat in _SDK_PATTERNS.items():
            if pat.search(text):
                sdks.add(sdk)
        for i, line in enumerate(text.splitlines(), 1):
            for m in _FLAG_CALL.finditer(line):
                usages.append({"flag": m.group(1), "path": path, "line": i})
            m = _HARDCODED.search(line)
            if m:
                hardcoded.append({"name": m.group(1), "value": m.group(2), "path": path, "line": i})
    used = {u["flag"] for u in usages}
    unregistered = sorted(used - set(known_flags))
    return {"sdks_detected": sorted(sdks), "flag_usages": usages, "hardcoded_flags": hardcoded,
            "flags_used_but_not_in_flagpilot": unregistered,
            "method": "deterministic regex scan (not AI)"}


async def analyse_repo(token, repo, branch, known_flags=()):
    paths = [p for p in await fetch_tree(token, repo, branch) if p.endswith(_CODE_EXT)
             and "node_modules/" not in p and "/vendor/" not in p][:_MAX_FILES]
    files = {}
    for p in paths:
        files[p] = await fetch_file(token, repo, p, branch)
    out = analyse_source(files, known_flags)
    out["files_scanned"] = len(files)
    out["file_paths"] = sorted(files)
    out["truncated"] = len(paths) >= _MAX_FILES
    return out
