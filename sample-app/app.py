"""DemoShop: sample e-commerce app whose checkout is controlled by Flagsmith.

Every visitor gets a stable identity; the new checkout experience is evaluated
per identity through the Flagsmith SDK, so FlagPilot's staged rollout decides
who sees it. The app emits real telemetry (checkout/payment attempts and
outcomes) to the FlagPilot backend, which is what the monitoring agent watches.

Demo story: the new checkout has a bug (higher payment failure rate). Users
bucketed OUT of the rollout see the legacy checkout and succeed; users bucketed
IN hit the bug. FlagPilot detects the failure-rate breach and recommends a
rollback.
"""
import os
import time
import random
import uuid

import httpx
from flagsmith import Flagsmith
from flask import Flask, g, render_template_string, request

FLAG = os.environ.get("DEMO_FLAG", "new_checkout_experience")
FLAGPILOT_API = os.environ.get("FLAGPILOT_API", "http://127.0.0.1:8000")
ENV_KEY = os.environ.get("FLAGSMITH_ENV_KEY", "WyrW7djq2YKPNJFqUnPcfK")

# Failure rate of the payment step, by which checkout the user was served.
# The new checkout carries the seeded bug; legacy is healthy.
FAIL_RATE_NEW = float(os.environ.get("FAIL_RATE_NEW", "0.15"))
FAIL_RATE_LEGACY = float(os.environ.get("FAIL_RATE_LEGACY", "0.02"))

flagsmith = Flagsmith(environment_key=ENV_KEY, api_url=os.environ.get("FLAGSMITH_API_URL", "https://api.flagsmith.com/api/v1/"))
app = Flask(__name__)

PAGE = """<!doctype html>
<title>DemoShop</title>
<body style="font-family:system-ui;max-width:640px;margin:40px auto">
<h1>DemoShop</h1>
<p style="background:#fff3cd;border:1px solid #e0c36a;padding:8px;font-size:14px"><b>Synthetic demo.</b> No real purchase, no real payment, no personal data. Checkout failures here are a planted test fault used to exercise FlagPilot rollback, not a real outage.</p>
<p>Visitor identity: <code>{{uid}}</code></p>
{% if checkout %}
  <h2>{{ 'New checkout experience' if new_checkout else 'Legacy checkout' }}</h2>
  <p>Flag <code>{{flag}}</code> evaluated <b>{{ 'ON' if new_checkout else 'OFF' }}</b> for this identity.</p>
  <form method="post" action="/pay"><button type="submit">Pay now</button></form>
{% elif result is not none %}
  <h2>{{ 'Payment failed' if result == 'failed' else 'Order confirmed' }}</h2>
  <p>{{ 'The seeded bug in the new checkout declined this payment.' if result == 'failed' else 'Thanks for your order.' }}</p>
  <a href="/checkout">Back to checkout</a>
{% else %}
  <p>A tiny store used to demonstrate FlagPilot release guarding.</p>
  <p><a href="/checkout">Go to checkout</a></p>
{% endif %}
</body>"""


def current_uid():
    uid = request.cookies.get("demoshop_uid") or request.args.get("uid")
    if not uid:
        uid = f"shopper-{uuid.uuid4().hex[:8]}"
    g.uid = uid
    return uid


def cur_flag():
    """Flag under test: the visitor's connected flag (cookie) or the env default."""
    return request.cookies.get("fp_flag") or FLAG


def cur_headers():
    """Auth for FlagPilot telemetry: a telemetry-only ingest key from the visitor's
    cookie (set by /connect), else the env session token used in local runs."""
    k = request.cookies.get("fp_ingest")
    if k:
        return {"X-FlagPilot-Ingest-Key": k}
    return _HEADERS


def flag_on(uid):
    flags = flagsmith.get_identity_flags(identifier=uid)
    return flags.is_feature_enabled(cur_flag())


# A demo workspace token (Supabase session) scopes this shop's telemetry to the
# demo user's FlagPilot workspace; without it events land in the public scope.
FLAGPILOT_TOKEN = os.environ.get("FLAGPILOT_TOKEN", "")
_HEADERS = {"Authorization": f"Bearer {FLAGPILOT_TOKEN}"} if FLAGPILOT_TOKEN else {}


TELEMETRY_STATS = {"sent": 0, "dropped": 0}


def telemetry(event, uid, new_checkout, extra=None):
    meta = {"uid": uid, "new_checkout": new_checkout, "source": "demoshop"}
    if extra:
        meta.update(extra)
    payload = {"flag": cur_flag(), "environment": os.environ.get("DEMO_ENV", "development"),
               "event": event, "meta": meta}
    # Retry only when the request clearly did not land (connect error, 429/5xx).
    # A read timeout is ambiguous, so it is NOT retried (avoids double-counting)
    # and is counted in TELEMETRY_STATS so loss is observable at /telemetry-stats.
    for attempt in range(3):
        try:
            r = httpx.post(f"{FLAGPILOT_API}/api/telemetry", json=payload,
                           headers=cur_headers(), timeout=20)
            if r.status_code < 400:
                TELEMETRY_STATS["sent"] += 1
                return
            if r.status_code not in (429, 500, 502, 503, 504):
                break
        except (httpx.ConnectError, httpx.ConnectTimeout):
            pass
        except Exception:
            break
        time.sleep(0.5 * (attempt + 1))
    TELEMETRY_STATS["dropped"] += 1
    print(f"telemetry dropped: {event}", flush=True)


@app.route("/health")
def health():
    resp = app.make_response({"ok": True})
    resp.headers["Access-Control-Allow-Origin"] = "*"   # readiness probe only, no data
    return resp


@app.route("/connect", methods=["POST"])
def connect():
    """Point this shop at a FlagPilot workspace. POST only (the key never appears in a URL,
    history, referrer or access log). The key is telemetry-write-only, bound to one flag,
    expires in 12h, and is kept in an HttpOnly cookie in this browser only."""
    key = request.form.get("key", "")
    flag = request.form.get("flag", "")
    resp = app.make_response(("", 303))
    resp.headers["Location"] = "/"
    if key.startswith("fpk_") and flag:
        secure = request.headers.get("x-forwarded-proto", request.scheme) == "https"
        resp.set_cookie("fp_ingest", key, httponly=True, secure=secure, samesite="Lax", max_age=12 * 3600)
        resp.set_cookie("fp_flag", flag, secure=secure, samesite="Lax", max_age=12 * 3600)
    return resp


@app.after_request
def _no_referrer(resp):
    resp.headers["Referrer-Policy"] = "no-referrer"
    return resp


@app.route("/telemetry-stats")
def telemetry_stats():
    return TELEMETRY_STATS


@app.route("/")
def index():
    current_uid()
    resp = app.make_response(render_template_string(PAGE, flag=cur_flag(), uid=g.uid))
    resp.set_cookie("demoshop_uid", g.uid)
    return resp


@app.route("/checkout")
def checkout():
    uid = current_uid()
    on = flag_on(uid)
    telemetry("checkout_attempt", uid, on)
    resp = app.make_response(render_template_string(PAGE, flag=cur_flag(), uid=uid, checkout=True, new_checkout=on))
    resp.set_cookie("demoshop_uid", uid)
    return resp


@app.route("/pay", methods=["POST"])
def pay():
    uid = current_uid()
    on = flag_on(uid)
    telemetry("payment_attempt", uid, on)
    fail_rate = FAIL_RATE_NEW if on else FAIL_RATE_LEGACY
    failed = random.random() < fail_rate
    telemetry("payment_failed" if failed else "payment_succeeded", uid, on,
              {"fail_rate_used": fail_rate})
    resp = app.make_response(render_template_string(
        PAGE, flag=cur_flag(), uid=uid, result="failed" if failed else "succeeded"))
    resp.set_cookie("demoshop_uid", uid)
    return resp


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")))
