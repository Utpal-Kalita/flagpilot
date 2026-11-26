import Link from "next/link";

export default function Home() {
  return (
    <>
      <header className="nav">
        <div className="wrap nav__bar">
          <a className="skip-link" href="#top">Skip to content</a>
          <Link className="nav__logo" href="/">
            <span className="mark mark--initial" aria-hidden="true">F</span>
            FlagPilot
          </Link>
          <nav className="nav__links" aria-label="Main">
            <div className="nav__item"><a className="nav__link" href="#how">How it works</a></div>
            <div className="nav__item"><a className="nav__link" href="#state">Planned vs effective</a></div>
            <div className="nav__item"><a className="nav__link" href="#demo">The demo</a></div>
          </nav>
          <div className="nav__actions">
            <Link className="nav__link" href="/login">Sign in</Link>
            <Link className="btn btn--primary" href="/dashboard">Open the console</Link>
          </div>
        </div>
      </header>

      <main id="top">
        <section className="hero section--hero">
          <div className="wrap">
            <div className="hero__in">
              <div className="hero__text">
                <h1>Feature flag rollout console for Flagsmith</h1>
                <p className="hero__lead">
                  FlagPilot plans staged rollouts on your Flagsmith project, watches the
                  exposed cohort, and recommends a rollback when metrics break. Only a
                  human can approve it.
                </p>
                <div className="btn-row">
                  <Link className="btn btn--primary" href="/dashboard">Open the console</Link>
                  <a className="btn btn--secondary" href="#demo">See the demo</a>
                </div>
                <p className="hero__proof">
                  Real Flagsmith segment splits. Every stage human-approved. Every action
                  in the audit log.
                </p>
              </div>

              <div className="hero__art" aria-hidden="true">
                <div className="win">
                  <div className="win__bar"><i /><i /><i />console · demo scenario</div>
                  <div className="win__body">
                    <div className="win__flag">
                      <span>new_checkout_experience</span>
                      <span className="win__pill win__pill--warn">rolled back</span>
                    </div>
                    <div className="win__row">
                      <span>Planned target</span>
                      <span className="muted">stage 2/4 · 10%</span>
                    </div>
                    <div className="win__row">
                      <span>Effective now</span>
                      <span>0% — disabled everywhere</span>
                    </div>
                    <div className="win__row">
                      <span className="win__verify">0% of 200 synthetic identities ON</span>
                    </div>
                    <div className="win__row">
                      <span className="win__verify--muted">verify allocation · audit · rollback</span>
                    </div>
                  </div>
                </div>
                <div className="note">
                  <p className="note__title">Incident on new_checkout_experience</p>
                  <div className="note__line"><i className="warn">!</i><span><b>payment_failed 12.7%</b> vs 2.0% baseline</span></div>
                  <div className="note__line"><i>→</i><span>Rollback recommended by the agent</span></div>
                  <div className="note__line"><i>✓</i><span><b>Approved by you.</b> Flag disabled</span></div>
                </div>
              </div>
              <p className="hero__art-note">The demo scenario in the console: synthetic shoppers, one seeded fault.</p>
            </div>
          </div>
        </section>

        <section id="how">
          <div className="wrap">
            <div className="section-head">
              <h2>How a rollout runs</h2>
              <p>
                The agent prepares and watches. You approve every live change.
              </p>
            </div>
            <div className="feat-grid">
              <div className="card">
                <h3>Plans staged rollouts</h3>
                <p>Prepares 10, 25, 50 and 100% stages as a real Flagsmith segment split, not a timer.</p>
              </div>
              <div className="card">
                <h3>Waits for your approval</h3>
                <p>A stage goes live only when you approve it. Ask any time and it proves the live allocation.</p>
              </div>
              <div className="card">
                <h3>Watches the exposed cohort</h3>
                <p>Scores telemetry against guardrail metrics for the identities the flag actually reached.</p>
              </div>
              <div className="card">
                <h3>Rolls back on your word</h3>
                <p>A breach raises an incident with a rollback recommendation. Your approval disables the flag in seconds.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="state" className="band">
          <div className="wrap">
            <div className="state-split">
              <div className="state-copy">
                <h2>Planned versus effective, always on the page</h2>
                <p>
                  A plan says what should be live. After a rollback the two disagree, and the
                  console says so: the plan's target stays visible next to the effective 0%,
                  marked rolled back, never quietly rewritten.
                </p>
                <p>
                  The same honesty runs through the audit log: who acted, what changed, and
                  when, in your timezone.
                </p>
              </div>
              <div className="win" aria-hidden="true">
                <div className="win__bar"><i /><i /><i />rollout plan · new_checkout_experience</div>
                <div className="win__body">
                  <div className="win__row">
                    <span>Plan target</span>
                    <span className="muted">10% at stage 2/4</span>
                  </div>
                  <div className="win__row">
                    <span>Effective allocation</span>
                    <span className="win__pill win__pill--warn">0% · rolled back</span>
                  </div>
                  <div className="win__row">
                    <span>Verified just now</span>
                    <span className="win__verify">0% of 200 synthetic identities ON</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="demo">
          <div className="wrap">
            <div className="section-head">
              <h2>The demo: a checkout that fails at 10%</h2>
              <p>
                A sample shop rolls out a new checkout to 10% of shoppers. The new checkout
                carries a seeded fault: payments fail for the exposed cohort while everyone
                else checks out fine. FlagPilot spots the cohort failure rate, recommends
                the rollback, and on approval the flag goes dark for everyone. Synthetic
                shoppers, real Flagsmith, real telemetry.
              </p>
            </div>
            <dl className="facts">
              <div><dt>Synthetic identities sampled</dt><dd>200</dd></div>
              <div><dt>Exposed cohort</dt><dd>10<small>%</small></dd></div>
              <div><dt>Payment failures, cohort vs baseline</dt><dd>12.7<small>% vs 2.0%</small></dd></div>
            </dl>
          </div>
        </section>
      </main>

      <footer className="closing footer footer--dark">
        <div className="wrap">
          <div className="closing__cta">
            <h2>Keep the kill switch yours.</h2>
            <div className="btn-row">
              <Link className="btn btn--primary" href="/dashboard">Open the console</Link>
            </div>
          </div>
          <div className="footer__legal">
            <span>FlagPilot · 2026 · built on Flagsmith for the Toggle Wars hackathon</span>
            <span>Synthetic shoppers and a seeded fault, labelled wherever they appear.</span>
          </div>
        </div>
      </footer>
    </>
  );
}
