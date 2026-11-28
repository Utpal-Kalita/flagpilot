"""Deterministic threshold-based anomaly detection. No LLM in the safety path."""
import threading

from . import store

_EVAL_LOCK = threading.Lock()  # telemetry arrives on parallel threads; serialise the check-then-create so one breach opens one incident

# metric -> (event_numerator, event_denominator, threshold, min_samples)
RULES = {
    "checkout_failure_rate": ("checkout_failed", "checkout_attempt", 0.10, 20),
    "payment_failure_rate": ("payment_failed", "payment_attempt", 0.10, 20),
    "error_rate": ("error", "request", 0.05, 50),
}

BASELINES = {
    "checkout_failure_rate": 0.02,
    "payment_failure_rate": 0.02,
    "error_rate": 0.01,
}

# Guardrail metrics among flag-exposed identities only. This is the signal a
# rollout actually needs: is the cohort seeing the new experience failing more?
EXPOSED_RULES = {
    "exposed_checkout_failure_rate": ("checkout_failed", "checkout_attempt", 0.10, 10),
    "exposed_payment_failure_rate": ("payment_failed", "payment_attempt", 0.10, 10),
}


def evaluate(flag: str, environment: str, owner: str = ""):
    with _EVAL_LOCK:
        return _evaluate(flag, environment, owner)


def _evaluate(flag: str, environment: str, owner: str = ""):
    """Evaluate all rules for a flag/environment/owner over the recent window.

    Returns a list of newly created (flag, metric, baseline, observed, incident_id)
    breaches. Deterministic on purpose: thresholds, not LLM judgement, trip incidents.
    """
    counts = store.recent_events(flag, environment, owner=owner)
    exposed = store.recent_events_exposed(flag, environment, owner=owner)
    breaches = []
    all_rules = [(counts, m, *r) for m, r in RULES.items()] + [
        (exposed, m, *r) for m, r in EXPOSED_RULES.items()
    ]
    for counts, metric, num_ev, den_ev, threshold, min_n in all_rules:
        den = counts.get(den_ev, 0)
        if den < min_n:
            continue
        observed = counts.get(num_ev, 0) / den
        if observed > threshold and not store.open_incident_for(flag, environment, metric, owner=owner):
            baseline = BASELINES.get(metric, BASELINES[metric.replace("exposed_", "")])
            iid = store.create_incident(flag, environment, metric, baseline, observed, owner=owner)
            store.log_audit("monitoring-agent", "incident_detected",
                            {"flag": flag, "metric": metric, "observed": observed, "incident": iid},
                            owner=owner)
            breaches.append((flag, metric, baseline, observed, iid))
    return breaches
