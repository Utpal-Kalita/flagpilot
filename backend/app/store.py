"""Persistence. SQLite locally; Supabase Postgres when configured.

Postgres is selected when DATABASE_URL is set, or assembled from components:
SUPABASE_DB_HOST, SUPABASE_DB_USER, SUPABASE_DB_NAME, SUPABASE_DB_PASSWORD.
This keeps the database password a deploy-time secret that never enters the repo.
Tables auto-create on startup (CREATE TABLE IF NOT EXISTS), so no migration
step is needed against a fresh Supabase project.
"""
import os
import sqlite3
import time
import json

DB_PATH = os.environ.get("FLAGPILOT_DB", "/tmp/flagpilot.db")


def _database_url():
    url = os.environ.get("DATABASE_URL")
    if url:
        return url
    host = os.environ.get("SUPABASE_DB_HOST")
    pw = os.environ.get("SUPABASE_DB_PASSWORD")
    if host and pw:
        user = os.environ.get("SUPABASE_DB_USER", "postgres")
        name = os.environ.get("SUPABASE_DB_NAME", "postgres")
        return f"postgresql://{user}:{pw}@{host}:5432/{name}"
    return None


DATABASE_URL = _database_url()
USE_PG = DATABASE_URL is not None

if USE_PG:
    import psycopg
    from psycopg.rows import dict_row

_DDL_SQLITE = """
CREATE TABLE IF NOT EXISTS telemetry_events(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL, flag TEXT NOT NULL, environment TEXT NOT NULL,
    event TEXT NOT NULL, meta TEXT, owner TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS incidents(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL, flag TEXT NOT NULL, environment TEXT NOT NULL,
    metric TEXT NOT NULL, baseline REAL NOT NULL, observed REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'awaiting_approval', resolution TEXT, owner TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS rollout_plans(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL, flag TEXT NOT NULL, feature_id INTEGER,
    environment TEXT NOT NULL, stages TEXT NOT NULL,
    current_stage INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending_approval', owner TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS flags_registry(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL, name TEXT NOT NULL UNIQUE, feature_id INTEGER,
    owner TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS github_connections(
    owner TEXT PRIMARY KEY, login TEXT NOT NULL, token_enc TEXT NOT NULL, repo TEXT, branch TEXT
);
CREATE TABLE IF NOT EXISTS audit_log(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT, owner TEXT NOT NULL DEFAULT ''
);
"""

_DDL_PG = _DDL_SQLITE.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "SERIAL PRIMARY KEY").replace(" REAL", " DOUBLE PRECISION")


class _Cursor:
    """Uniform dict-row cursor over sqlite3/psycopg."""

    def __init__(self, cur):
        self._cur = cur

    def execute(self, sql, params=()):
        if USE_PG:
            sql = sql.replace("?", "%s")
        self._cur.execute(sql, params)
        return self

    def fetchone(self):
        return self._cur.fetchone()

    def fetchall(self):
        return self._cur.fetchall()

    def __iter__(self):
        return iter(self._cur)

    @property
    def lastrowid(self):
        return self._cur.lastrowid


import threading
_tls = threading.local()


class _Conn:
    def __init__(self):
        if USE_PG:
            # One connection per thread, reused: opening a pooler connection costs
            # ~0.5-1s from far away, and a request makes many small queries.
            c = getattr(_tls, "pg", None)
            if c is None or c.closed or c.broken:
                c = psycopg.connect(DATABASE_URL, row_factory=dict_row, autocommit=False,
                                    connect_timeout=15)
                _tls.pg = c
            self._c = c
        else:
            self._c = sqlite3.connect(DB_PATH)
            self._c.row_factory = sqlite3.Row

    def execute(self, sql, params=()):
        return _Cursor(self._c.cursor()).execute(sql, params)

    def executescript(self, script):
        for stmt in script.split(";"):
            stmt = stmt.strip()
            if stmt:
                self.execute(stmt)

    def commit(self):
        self._c.commit()

    def close(self):
        if USE_PG:
            try:
                self._c.rollback()  # end any open transaction; keep the connection
            except Exception:
                _tls.pg = None
        else:
            self._c.close()


def _conn():
    return _Conn()


_OWNER_TABLES = ("telemetry_events", "incidents", "rollout_plans", "audit_log")


def register_flag(name, feature_id, owner):
    c = _conn()
    c.execute("INSERT INTO flags_registry(ts,name,feature_id,owner) VALUES(?,?,?,?)",
              (time.time(), name, feature_id, owner))
    c.commit()
    c.close()


def claim_flag(name, owner):
    """Atomically claim a flag name for owner (feature_id pending) with a fresh
    operation id. Returns the registry record, which may belong to someone else
    if they won the race. A same-owner pending claim keeps its original op_id so
    a retry can recognise its own earlier write."""
    import uuid
    c = _conn()
    try:
        c.execute("INSERT INTO flags_registry(ts,name,feature_id,owner,op_id) VALUES(?,?,?,?,?)",
                  (time.time(), name, None, owner, uuid.uuid4().hex))
        c.commit()
    except Exception:
        pass  # UNIQUE(name): someone already holds it; the read below decides
    finally:
        c.close()
    return flag_record(name)


def release_claim(name, owner):
    """Drop a still-pending (no feature) claim, e.g. when the upstream name is
    taken by something we did not write."""
    c = _conn()
    c.execute("DELETE FROM flags_registry WHERE name=? AND owner=? AND feature_id IS NULL", (name, owner))
    c.commit()
    c.close()


def set_flag_feature_id(name, feature_id, owner):
    c = _conn()
    c.execute("UPDATE flags_registry SET feature_id=? WHERE name=? AND owner=?", (feature_id, name, owner))
    c.commit()
    c.close()


def flag_record(name):
    c = _conn()
    r = c.execute("SELECT * FROM flags_registry WHERE name=?", (name,)).fetchone()
    c.close()
    return dict(r) if r else None


def list_flag_records(owner):
    c = _conn()
    rows = [dict(r) for r in c.execute(
        "SELECT * FROM flags_registry WHERE owner=? ORDER BY id DESC", (owner,))]
    c.close()
    return rows


def seed_flag_owner(name, feature_id, owner):
    """Reserve a pre-existing Flagsmith flag to an owner if not yet registered."""
    if not flag_record(name):
        register_flag(name, feature_id, owner)


def seed_flag_owners(features, owner):
    """Bulk version of seed_flag_owner: one connection, one read, inserts only
    names not yet registered (UNIQUE(name) still arbitrates races)."""
    c = _conn()
    try:
        have = {r["name"] for r in c.execute("SELECT name FROM flags_registry")}
        for feat in features:
            if feat["name"] in have:
                continue
            try:
                c.execute("INSERT INTO flags_registry(ts,name,feature_id,owner) VALUES(?,?,?,?)",
                          (time.time(), feat["name"], feat.get("id"), owner))
                c.commit()
            except Exception:
                c._c.rollback()
    finally:
        c.close()


def init():
    c = _conn()
    c.executescript(_DDL_PG if USE_PG else _DDL_SQLITE)
    if USE_PG:
        # REAL is float4 in Postgres: epoch seconds lose ~minutes of precision.
        # Widen any such column created by an earlier version.
        for r in c.execute("SELECT table_name, column_name FROM information_schema.columns "
                           "WHERE table_schema='public' AND data_type='real'").fetchall():
            c.execute(f'ALTER TABLE "{r["table_name"]}" ALTER COLUMN "{r["column_name"]}" TYPE DOUBLE PRECISION')
    # Legacy duplicates (created before dedupe existed): keep the oldest open
    # plan per owner+flag+environment, mark the rest 'superseded' (rows kept).
    c.execute("UPDATE rollout_plans SET status='superseded' WHERE status IN ('pending_approval','active') "
              "AND id NOT IN (SELECT MIN(id) FROM rollout_plans WHERE status IN ('pending_approval','active') "
              "GROUP BY owner, flag, environment)")
    try:
        c.execute("CREATE UNIQUE INDEX IF NOT EXISTS one_open_plan ON rollout_plans(owner, flag, environment) "
                  "WHERE status IN ('pending_approval','active')")
    except Exception:
        if USE_PG:
            c.rollback()   # pre-existing duplicate open plans: keep app-level dedupe
    # Provenance token for flag-creation writes (see main.create_flag).
    if USE_PG:
        c.execute("ALTER TABLE flags_registry ADD COLUMN IF NOT EXISTS op_id TEXT")
    else:
        fcols = [r["name"] for r in c.execute("PRAGMA table_info(flags_registry)").fetchall()]
        if "op_id" not in fcols:
            c.execute("ALTER TABLE flags_registry ADD COLUMN op_id TEXT")
    # Migrate tables created before per-user ownership existed.
    for table in _OWNER_TABLES:
        if USE_PG:
            c.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS owner TEXT NOT NULL DEFAULT ''")
        else:
            cols = [r["name"] for r in c.execute(f"PRAGMA table_info({table})").fetchall()]
            if "owner" not in cols:
                c.execute(f"ALTER TABLE {table} ADD COLUMN owner TEXT NOT NULL DEFAULT ''")
    c.commit()
    c.close()


def log_audit(actor, action, detail="", owner=""):
    c = _conn()
    c.execute("INSERT INTO audit_log(ts,actor,action,detail,owner) VALUES(?,?,?,?,?)",
              (time.time(), actor, action, detail if isinstance(detail, str) else json.dumps(detail), owner))
    c.commit()
    c.close()


def add_event(flag, environment, event, meta=None, owner=""):
    add_events_bulk(flag, environment, [(event, meta or {})], owner=owner)


def add_events_bulk(flag, environment, events, owner=""):
    """Insert many telemetry events in one connection (remote Postgres latency)."""
    if not events:
        return
    c = _conn()
    cur = c._c.cursor()
    now = time.time()
    ph = "%s" if USE_PG else "?"
    cur.executemany(
        f"INSERT INTO telemetry_events(ts,flag,environment,event,meta,owner) VALUES({ph},{ph},{ph},{ph},{ph},{ph})",
        [(now, flag, environment, ev, json.dumps(m), owner) for ev, m in events],
    )
    c.commit()
    c.close()


def recent_events(flag, environment, window_s=300, owner=""):
    c = _conn()
    rows = c.execute(
        "SELECT event, COUNT(*) n FROM telemetry_events WHERE flag=? AND environment=? AND owner=? AND ts>? GROUP BY event",
        (flag, environment, owner, time.time() - window_s),
    ).fetchall()
    c.close()
    return {r["event"]: r["n"] for r in rows}


def recent_events_exposed(flag, environment, window_s=300, owner=""):
    """Counts for events from identities the flag was ON for (meta.new_checkout)."""
    if USE_PG:
        sql = (
            "SELECT event, COUNT(*) n FROM telemetry_events WHERE flag=%s AND environment=%s AND owner=%s AND ts>%s"
            " AND (meta::jsonb ->> 'new_checkout')::boolean GROUP BY event"
        )
        c = _conn()
        rows = c.execute(sql, (flag, environment, owner, time.time() - window_s)).fetchall()
    else:
        c = _conn()
        rows = c.execute(
            "SELECT event, COUNT(*) n FROM telemetry_events WHERE flag=? AND environment=? AND owner=? AND ts>?"
            " AND json_extract(meta, '$.new_checkout') IN (1, 'true') GROUP BY event",
            (flag, environment, owner, time.time() - window_s),
        ).fetchall()
    c.close()
    return {r["event"]: r["n"] for r in rows}


def create_incident(flag, environment, metric, baseline, observed, owner=""):
    c = _conn()
    if USE_PG:
        row = c.execute(
            "INSERT INTO incidents(ts,flag,environment,metric,baseline,observed,owner) VALUES(%s,%s,%s,%s,%s,%s,%s) RETURNING id",
            (time.time(), flag, environment, metric, baseline, observed, owner),
        ).fetchone()
        iid = row["id"]
    else:
        cur = c.execute(
            "INSERT INTO incidents(ts,flag,environment,metric,baseline,observed,owner) VALUES(?,?,?,?,?,?,?)",
            (time.time(), flag, environment, metric, baseline, observed, owner),
        )
        iid = cur.lastrowid
    c.commit()
    c.close()
    return iid


def open_incident_for(flag, environment, metric, owner=""):
    c = _conn()
    r = c.execute(
        "SELECT id FROM incidents WHERE flag=? AND environment=? AND metric=? AND owner=? AND status='awaiting_approval'",
        (flag, environment, metric, owner),
    ).fetchone()
    c.close()
    return r["id"] if r else None


def get_incident(iid):
    c = _conn()
    r = c.execute("SELECT * FROM incidents WHERE id=?", (iid,)).fetchone()
    c.close()
    return dict(r) if r else None


def resolve_incident(iid, status, resolution):
    c = _conn()
    c.execute("UPDATE incidents SET status=?, resolution=? WHERE id=?", (status, resolution, iid))
    c.commit()
    c.close()


def list_incidents(owner=""):
    c = _conn()
    rows = [dict(r) for r in c.execute(
        "SELECT * FROM incidents WHERE owner=? ORDER BY id DESC LIMIT 50", (owner,))]
    c.close()
    return rows


def save_plan(flag, feature_id, environment, stages, owner=""):
    """Returns the id of the single open plan for owner+flag+environment,
    creating it only if none exists. The partial unique index makes this
    safe under concurrent requests on any worker."""
    try:
        return _save_plan(flag, feature_id, environment, stages, owner)
    except Exception:
        c = _conn()
        ph = "%s" if USE_PG else "?"
        r = c.execute(f"SELECT id FROM rollout_plans WHERE owner={ph} AND flag={ph} AND environment={ph} "
                      "AND status IN ('pending_approval','active') ORDER BY id LIMIT 1",
                      (owner, flag, environment)).fetchone()
        c.close()
        if r:
            return r["id"]
        raise


def _save_plan(flag, feature_id, environment, stages, owner=""):
    c = _conn()
    if USE_PG:
        row = c.execute(
            "INSERT INTO rollout_plans(ts,flag,feature_id,environment,stages,owner) VALUES(%s,%s,%s,%s,%s,%s) RETURNING id",
            (time.time(), flag, feature_id, environment, json.dumps(stages), owner),
        ).fetchone()
        pid = row["id"]
    else:
        cur = c.execute(
            "INSERT INTO rollout_plans(ts,flag,feature_id,environment,stages,owner) VALUES(?,?,?,?,?,?)",
            (time.time(), flag, feature_id, environment, json.dumps(stages), owner),
        )
        pid = cur.lastrowid
    c.commit()
    c.close()
    return pid


def claim_stage(pid, expected_stage):
    """Atomic compare-and-set: advance current_stage only if it still equals
    expected_stage and the plan is not rolled back. True only for the single
    caller that wins, across workers and restarts (the DB decides)."""
    c = _conn()
    ph = "%s" if USE_PG else "?"
    cur = c.execute(
        f"UPDATE rollout_plans SET current_stage=current_stage+1 WHERE id={ph} AND current_stage={ph} "
        "AND status IN ('pending_approval','active') RETURNING id", (pid, expected_stage))
    won = len(cur.fetchall()) == 1
    c.commit()
    c.close()
    return won


def get_plan(pid):
    c = _conn()
    r = c.execute("SELECT * FROM rollout_plans WHERE id=?", (pid,)).fetchone()
    c.close()
    if not r:
        return None
    d = dict(r)
    d["stages"] = json.loads(d["stages"])
    return d


def mark_plans_rolled_back(flag, environment, owner):
    """Set every not-finished plan for this flag+environment to rolled_back.
    Returns the ids affected so the audit entry can name them."""
    c = _conn()
    if USE_PG:
        cur = c.execute(
            "UPDATE rollout_plans SET status='rolled_back' WHERE flag=? AND environment=? "
            "AND owner=? AND status IN ('pending_approval','active','complete') RETURNING id",
            (flag, environment, owner))
        ids = [r["id"] for r in cur.fetchall()]
    else:
        ids = [r["id"] for r in c.execute(
            "SELECT id FROM rollout_plans WHERE flag=? AND environment=? AND owner=? "
            "AND status IN ('pending_approval','active','complete')", (flag, environment, owner)).fetchall()]
        c.execute("UPDATE rollout_plans SET status='rolled_back' WHERE flag=? AND environment=? "
                  "AND owner=? AND status IN ('pending_approval','active','complete')",
                  (flag, environment, owner))
    c.commit()
    c.close()
    return ids


def update_plan(pid, **fields):
    c = _conn()
    sets = ",".join(f"{k}=?" for k in fields)
    c.execute(f"UPDATE rollout_plans SET {sets} WHERE id=?", (*fields.values(), pid))
    c.commit()
    c.close()


def flag_owner(flag, environment):
    """Owner sub that first claimed this flag in this environment, or None."""
    c = _conn()
    r = c.execute(
        "SELECT owner FROM rollout_plans WHERE flag=? AND environment=? AND owner<>'' ORDER BY id LIMIT 1",
        (flag, environment),
    ).fetchone()
    c.close()
    return r["owner"] if r else None


def list_plans(owner=""):
    c = _conn()
    rows = []
    for r in c.execute("SELECT * FROM rollout_plans WHERE owner=? ORDER BY id DESC LIMIT 20", (owner,)):
        d = dict(r)
        d["stages"] = json.loads(d["stages"])
        rows.append(d)
    c.close()
    return rows


def gh_save(owner, login, token_enc):
    c = _conn()
    c.execute("DELETE FROM github_connections WHERE owner=?", (owner,))
    c.execute("INSERT INTO github_connections(owner,login,token_enc,repo,branch) VALUES(?,?,?,NULL,NULL)",
              (owner, login, token_enc))
    c.commit(); c.close()


def gh_get(owner):
    c = _conn()
    r = c.execute("SELECT * FROM github_connections WHERE owner=?", (owner,)).fetchone()
    c.close()
    return dict(r) if r else None


def gh_select(owner, repo, branch):
    c = _conn()
    c.execute("UPDATE github_connections SET repo=?, branch=? WHERE owner=?", (repo, branch, owner))
    c.commit(); c.close()


def gh_delete(owner):
    c = _conn()
    c.execute("DELETE FROM github_connections WHERE owner=?", (owner,))
    c.commit(); c.close()
