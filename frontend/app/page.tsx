import Link from "next/link";

export default function Home() {
  return (
    <main style={{ fontFamily: "system-ui", color: "#111" }}>
      <section style={{ maxWidth: 860, margin: "0 auto", padding: "96px 20px 64px" }}>
        <p style={{ color: "#666", letterSpacing: 1, textTransform: "uppercase", fontSize: 13 }}>
          FlagPilot
        </p>
        <h1 style={{ fontSize: 44, lineHeight: 1.1, margin: "12px 0" }}>
          Ship features behind flags. Let an agent watch the rollout. Keep the kill switch yours.
        </h1>
        <p style={{ fontSize: 18, color: "#444", maxWidth: 640 }}>
          FlagPilot is an AI release-engineering agent built on Flagsmith. It plans staged
          rollouts, watches real telemetry for the exposed cohort, and when something breaks it
          recommends a rollback — but only a human can approve the kill.
        </p>
        <p style={{ marginTop: 24 }}>
          <Link href="/dashboard" style={{ background: "#111", color: "#fff", padding: "12px 20px", borderRadius: 6, textDecoration: "none" }}>
            Open the console
          </Link>{" "}
          <Link href="/login" style={{ marginLeft: 12, color: "#111" }}>
            Sign in
          </Link>
        </p>
      </section>

      <section style={{ maxWidth: 860, margin: "0 auto", padding: "32px 20px" }}>
        <h2>The problem</h2>
        <p style={{ color: "#444" }}>
          Rolling a feature to 100% at once is how small bugs become outages. Rolling out in
          stages by hand means staring at dashboards while users hit errors nobody is counting.
        </p>
      </section>

      <section style={{ maxWidth: 860, margin: "0 auto", padding: "32px 20px" }}>
        <h2>How it works</h2>
        <ol style={{ color: "#444", lineHeight: 1.8 }}>
          <li><b>Plan.</b> FlagPilot prepares a staged rollout — 10%, 25%, 50%, 100% — as a real
            Flagsmith segment split, not a timer.</li>
          <li><b>Approve.</b> Every stage goes live only when a human approves it. The allocation
            is verifiable: ask and FlagPilot evaluates hundreds of identities to prove the split.</li>
          <li><b>Watch.</b> Telemetry from the app is scored against guardrail metrics for the
            identities actually exposed to the flag — the cohort where a bug shows up first.</li>
          <li><b>Protect.</b> A breach raises an incident with a rollback recommendation. Your
            approval disables the flag for every identity through Flagsmith, in seconds.</li>
        </ol>
      </section>

      <section style={{ maxWidth: 860, margin: "0 auto", padding: "32px 20px 96px" }}>
        <h2>The demo</h2>
        <p style={{ color: "#444" }}>
          A sample shop rolls out a new checkout to 10% of shoppers. The new checkout carries a
          seeded fault: payments fail for the exposed cohort while legacy shoppers check out fine.
          FlagPilot spots the cohort failure rate, recommends the rollback, and on approval the
          flag goes dark for everyone. Synthetic shoppers, real Flagsmith, real telemetry.
        </p>
      </section>
    </main>
  );
}
