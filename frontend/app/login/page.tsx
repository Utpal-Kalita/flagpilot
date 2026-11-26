"use client";

import { useState } from "react";
import Link from "next/link";
import { supabase } from "../../lib/supabase";
import { useRouter } from "next/navigation";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [msg, setMsg] = useState("");
  const router = useRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) {
      setMsg("Auth is not configured yet (missing NEXT_PUBLIC_SUPABASE_* env).");
      return;
    }
    const res =
      mode === "signin"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password });
    if (res.error) setMsg(res.error.message);
    else if (res.data.session) router.push("/dashboard");
    else setMsg("Check your email to confirm, then sign in.");
  }

  return (
    <main className="login-wrap">
      <div className="fpanel login-card">
        <Link className="nav__logo" href="/">
          <span className="mark mark--initial" aria-hidden="true">F</span>
          FlagPilot
        </Link>
        <h1>{mode === "signin" ? "Sign in" : "Create your account"}</h1>
        <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
          <label>
            Email
            <input type="email" autoComplete="email" value={email} required
              onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>
            Password
            <input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"}
              value={password} required onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button type="submit" className="btn btn--primary">
            {mode === "signin" ? "Sign in" : "Sign up"}
          </button>
        </form>
        {msg && <p className="err">{msg}</p>}
        <p style={{ margin: 0, fontSize: 14 }}>
          <a className="link" href="#" style={{ textDecoration: "none" }}
            onClick={(e) => { e.preventDefault(); setMode(mode === "signin" ? "signup" : "signin"); }}>
            {mode === "signin" ? "Need an account? Sign up" : "Have an account? Sign in"}
          </a>
        </p>
      </div>
    </main>
  );
}
