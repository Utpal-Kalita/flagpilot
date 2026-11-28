// Detection rules shown in the UI. LIVE_RULES mirrors backend/app/detection.py
// (the backend is the authority in live mode; these values are for display).
import type { Thresholds } from "./types";

export const LIVE_RULES: Record<string, { label: string; threshold: number; baseline: number; min: number }> = {
  checkout_failure_rate: { label: "Checkout failure rate", threshold: 0.1, baseline: 0.02, min: 20 },
  payment_failure_rate: { label: "Payment failure rate", threshold: 0.1, baseline: 0.02, min: 20 },
  error_rate: { label: "Error rate", threshold: 0.05, baseline: 0.01, min: 50 },
  exposed_checkout_failure_rate: { label: "Checkout failure rate (exposed users)", threshold: 0.1, baseline: 0.02, min: 10 },
  exposed_payment_failure_rate: { label: "Payment failure rate (exposed users)", threshold: 0.1, baseline: 0.02, min: 10 },
};

export const DEFAULT_THRESHOLDS: Thresholds = {
  errorRate: 0.05,
  checkoutFail: 0.1,
  p95: 800,
  minRequests: 200,
};

export const GLOSSARY = {
  rollout: "The share of users who receive a feature. Flagsmith decides per user, so 25% means one in four users sees it.",
  exposure: "The percentage of users currently served the new feature by Flagsmith.",
  errorRate: "Failed requests divided by all requests over the detection window.",
  p95: "95th-percentile latency: 95% of requests completed faster than this.",
  threshold: "A fixed limit. When the observed value stays above it for the detection window, FlagPilot opens an incident. No model or prediction is involved.",
  rollback: "Setting the feature's exposure back to 0% in Flagsmith, so every user returns to the previous experience.",
  verification: "After the change, FlagPilot evaluates sample identities against Flagsmith and checks how many still receive the feature.",
  simulated: "Synthetic traffic generated in your browser for the Demo Shop. It is not production data.",
  severity: "SEV1: customer-facing failure on a critical path. SEV2: threshold breached on a degraded but working path.",
} as const;
