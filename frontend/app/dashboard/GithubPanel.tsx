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
    try { await fn(); setMsg(null); }
    catch (e) { setMsg({ kind: "fail", text: String(e) }); }
    finally { setBusy(false); }
  }

  return (
    <section>
      <div className="fpanel">
        <h2>GitHub repository scan</h2>
        <p className="muted">
          Connects with your own fine-grained access token (read-only is enough). There is no
          GitHub OAuth app yet. The scan is a deterministic pattern search, not AI.
          {ai && ` AI provider: ${ai.provider_connected ? "connected" : "not connected, rule-based only"}.`}
        </p>
        {st && !st.enabled && <p className="muted">GitHub connections are not enabled on this deployment.</p>}
        {st?.enabled && !st.connected && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input type="password" autoComplete="off" value={token} aria-label="GitHub token"
              onChange={(e) => setToken(e.target.value)} placeholder="github_pat_..."
              style={{ flex: 1, minWidth: 200, height: 40, padding: "0 12px" }} />
            <button className="btn btn--primary btn--sm" disabled={busy || token.length < 10}
              onClick={() => run("Verifying token with GitHub...", async () => {
                await api.ghConnect(token); setToken(""); await load();
              })}>Connect</button>
          </div>
        )}
        {st?.connected && (
          <div>
            <p>Connected as <b>{st.login}</b>{st.repo && <> · repo <b>{st.repo}</b></>}</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <select value={repo} onChange={(e) => setRepo(e.target.value)} aria-label="Repository"
                style={{ height: 40, minWidth: 220 }}>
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
              <button className="btn btn--secondary btn--sm" disabled={busy}
                onClick={() => run("Disconnecting...", async () => { await api.ghDisconnect(); setResult(null); await load(); })}>Disconnect</button>
            </div>
          </div>
        )}
        {msg && <p className={msg.kind === "fail" ? "err" : "muted"} role="status">{msg.text}</p>}
        {result && (
          <div>
            <p>{result.files_scanned} files scanned{result.truncated ? " (capped)" : ""} · {result.method}</p>
            <p>SDKs: {result.sdks_detected.join(", ") || "none detected"}</p>
            <ul>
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
