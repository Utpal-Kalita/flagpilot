"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function GithubPanel() {
  const [st, setSt] = useState<any>(null);
  const [ai, setAi] = useState<any>(null);
  const [token, setToken] = useState("");
  const [repos, setRepos] = useState<any[]>([]);
  const [repo, setRepo] = useState("");
  const [result, setResult] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [desc, setDesc] = useState("");
  const [prop, setProp] = useState<any>(null);
  const [patch, setPatch] = useState<any>(null);
  const [armed, setArmed] = useState(false);
  const [pr, setPr] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const s: any = await api.ghStatus();
      setSt(s);
      setAi(await api.aiStatus());
      if (s.connected) setRepos((await api.ghRepos()) as any[]);
    } catch (e) { setMsg({ kind: "fail", text: String(e) }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(true); setMsg({ kind: "pending", text: label });
    try { await fn(); setMsg((m) => (m && m.kind === "ok" ? m : null)); }
    catch (e) { setMsg({ kind: "fail", text: String(e) }); }
    finally { setBusy(false); }
  }

  return (
    <section>
      <div className="fpanel gh-panel">
        <div className="gh-block">
          <h2>GitHub repository scan</h2>
          <p className="muted gh-intro">
            Connects with your own fine-grained access token. Read-only access is enough to scan; opening a pull request also needs Contents and Pull requests write access. There is no
            GitHub OAuth app yet. The scan is a deterministic pattern search, not AI.
            {ai && ` AI provider: ${ai.provider_connected ? "connected" : "not connected, rule-based only"}.`}
          </p>
          {st && !st.enabled && <p className="muted gh-intro">GitHub connections are not enabled on this deployment.</p>}
          {st?.enabled && !st.connected && (
            <div className="gh-row">
              <input type="password" autoComplete="off" value={token} aria-label="GitHub token"
                onChange={(e) => setToken(e.target.value)} placeholder="github_pat_..."
                className="gh-input gh-input--mono" />
              <button className="btn btn--primary btn--sm" disabled={busy || token.length < 10}
                onClick={() => run("Verifying token with GitHub...", async () => {
                  await api.ghConnect(token); setToken(""); await load();
                })}>Connect</button>
            </div>
          )}
          {st?.connected && (
            <div className="gh-conn">
              <p className="gh-connected">Connected as <b>{st.login}</b>{st.repo && <> · repo <b>{st.repo}</b></>}</p>
              <div className="gh-row">
                <select value={repo} onChange={(e) => setRepo(e.target.value)} aria-label="Repository"
                  className="gh-select">
                  <option value="">Select a repository</option>
                  {repos.map((r) => <option key={r.full_name} value={r.full_name}>{r.full_name}</option>)}
                </select>
                <button className="btn btn--secondary btn--sm" disabled={busy || !repo}
                  onClick={() => run("Selecting...", async () => {
                    const r = repos.find((x) => x.full_name === repo);
                    await api.ghSelect(repo, r?.default_branch || "main"); await load();
                  })}>Select</button>
                <button className="btn btn--primary btn--sm" disabled={busy || !st.repo}
                  onClick={() => run("Scanning repository...", async () => setResult(await api.ghAnalyse()))}>Scan</button>
                <button className="btn btn--secondary btn--sm" disabled={busy || !st.repo}
                  onClick={() => run("Building diff preview...", async () => { setArmed(false); setPr(null); setPatch(await api.ghProposePatches()); })}>Preview code changes</button>
                <button className="btn btn--secondary btn--sm" disabled={busy}
                  onClick={() => run("Disconnecting...", async () => { await api.ghDisconnect(); setResult(null); await load(); })}>Disconnect</button>
              </div>
            </div>
          )}
        </div>
        <div className="gh-block">
          <h3>Describe a feature</h3>
          {ai?.provider_connected && <p className="gh-result__meta" role="note">{ai.provider_privacy} Sent: {ai.sent_to_provider}.</p>}
          <div className="gh-row">
            <input value={desc} aria-label="Feature description" onChange={(e) => setDesc(e.target.value)}
              placeholder="Integrate a new checkout experience. Keep the existing one as default."
              className="gh-input" />
            <button className="btn btn--primary btn--sm" disabled={busy || desc.trim().length < 5}
              onClick={() => run("Preparing proposal...", async () => setProp(await api.propose(desc)))}>Propose</button>
          </div>
          {prop && (
            <div className="gh-result">
              <div className="gh-result__head">
                <span className={`gh-chip ${prop.source === "ai" ? "gh-chip--ai" : "gh-chip--rule"}`}>
                  {prop.source === "ai" ? "AI" : "rule-based"}
                </span>
                <span className="gh-chip">{prop.repo_scanned ? "repo scanned" : "no repo scanned"}</span>
              </div>
              <p className="gh-result__meta">
                Source: {prop.source === "ai" ? "AI provider" : `rule-based fallback (${prop.fallback_reason || "no AI provider connected"})`} ·{" "}
                {prop.repo_scanned ? "repo scanned" : "no repo scanned"} · {prop.note}
              </p>
              <p className="gh-flag">Flag: <code>{prop.flag_name}</code> (disabled by default)</p>
              <div hidden={prop.integration_points.length === 0}>
                <p className="gh-sub">Integration points</p>
                <ul className="gh-list">
                  {prop.integration_points.map((p: any, i: number) => <li key={i}><code>{p.path}</code>: {p.reason}</li>)}
                </ul>
              </div>
              <div>
                <p className="gh-sub">Steps</p>
                <ul className="gh-list">
                  {prop.steps.map((p: string, i: number) => <li key={"s" + i}>{p}</li>)}
                </ul>
              </div>
              <div className="gh-row">
                <button className="btn btn--secondary btn--sm" disabled={busy}
                  onClick={() => run(`Creating ${prop.flag_name}...`, async () => { await api.createFlag({ name: prop.flag_name, description: "Proposed by FlagPilot" }); setMsg({ kind: "ok", text: `Created ${prop.flag_name}. See Flags below.` }); })}>
                  Create this flag
                </button>
              </div>
            </div>
          )}
        </div>
        {patch && (
          <div className="gh-block gh-patch">
            <h3>Proposed code changes</h3>
            <p className="gh-result__meta">{patch.method}. Limited: only Python files that already create a Flagsmith client, and only hard-coded ENABLE_/FEATURE_/FF_/FLAG_ constants. This is not AI code generation and nothing runs your tests.</p>
            {patch.patches.length === 0 && <p className="muted">No safely patchable constants found.</p>}
            {patch.patches.map((p: any) => (
              <pre key={p.path} className="gh-diff" aria-label={`Diff for ${p.path}`}>{p.diff}</pre>))}
            {patch.skipped.length > 0 && (
              <div>
                <p className="gh-sub">Needs manual change</p>
                <ul className="gh-list">{patch.skipped.map((s: any, i: number) => <li key={i}><code>{s.name}</code> in {s.path}: {s.reason}</li>)}</ul>
              </div>)}
            {patch.patches.length > 0 && !pr && (
              <div className="gh-row">
                {!armed
                  ? <button className="btn btn--secondary btn--sm" disabled={busy} onClick={() => setArmed(true)}>Open pull request...</button>
                  : <>
                    <span className="muted">This creates a branch and a pull request in {st?.repo}. Continue?</span>
                    <button className="btn btn--primary btn--sm" disabled={busy}
                      onClick={() => run("Opening pull request...", async () => { setPr(await api.ghPatchPr()); setArmed(false); })}>Yes, open it</button>
                    <button className="btn btn--secondary btn--sm" disabled={busy} onClick={() => setArmed(false)}>Cancel</button>
                  </>}
              </div>)}
            {pr && <p className="gh-connected">Pull request opened: <a href={pr.pr_url} target="_blank" rel="noreferrer">{pr.pr_url}</a></p>}
          </div>)}
        {msg && <p className={msg.kind === "fail" ? "err" : "muted"} role="status">{msg.text}</p>}
        {result && (
          <div className="gh-scan">
            <p>{result.files_scanned} files scanned{result.truncated ? " (capped)" : ""} · {result.method}</p>
            <p>SDKs: {result.sdks_detected.join(", ") || "none detected"}</p>
            <ul className="gh-list">
              {result.flag_usages.slice(0, 20).map((u: any, i: number) => (
                <li key={i}><code>{u.flag}</code> at {u.path}:{u.line}</li>))}
              {result.hardcoded_flags.slice(0, 20).map((u: any, i: number) => (
                <li key={"h" + i}>Hard-coded <code>{u.name}={u.value}</code> at {u.path}:{u.line}</li>))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
