import os, tempfile, threading
os.environ.pop("DATABASE_URL", None)
os.environ["FLAGPILOT_DB"] = os.path.join(tempfile.mkdtemp(), "t.db")
from app import store


def _run(fn, n=12):
    out = []
    ts = [threading.Thread(target=lambda: out.append(fn())) for _ in range(n)]
    [t.start() for t in ts]; [t.join() for t in ts]
    return out


def test_concurrent_prepare_creates_one_plan():
    store.init()
    ids = _run(lambda: store.save_plan("f1", 1, "development", [10, 100], owner="u"))
    assert len(set(ids)) == 1


def test_concurrent_stage_claim_has_single_winner():
    store.init()
    pid = store.save_plan("f2", 2, "development", [10, 100], owner="u")
    def claim():
        try:
            return store.claim_stage(pid, 0)
        except Exception:   # sqlite file lock under 12 threads: counts as a non-win
            return False
    wins = _run(claim)
    assert wins.count(True) == 1
    assert store.get_plan(pid)["current_stage"] == 1


def test_legacy_duplicates_are_superseded_then_index_applies():
    store.init()
    c = store._conn()
    c.execute("DROP INDEX IF EXISTS one_open_plan")
    for _ in range(3):
        c.execute("INSERT INTO rollout_plans(ts,flag,feature_id,environment,stages,owner) VALUES(1,'f3',3,'development','[10]','u')")
    c.commit(); c.close()
    store.init()
    open_ = [p for p in store.list_plans(owner="u") if p["flag"] == "f3" and p["status"] in ("pending_approval", "active")]
    assert len(open_) == 1
