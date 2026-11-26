"use client";

import { useState } from "react";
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
    const { error } =
      mode === "signin"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password });
    if (error) setMsg(error.message);
    else if (mode === "signup") setMsg("Check your email to confirm, then sign in.");
    else router.push("/dashboard");
  }

  return (
    <main style={{ maxWidth: 380, margin: "80px auto", fontFamily: "system-ui" }}>
      <h1>{mode === "signin" ? "Sign in" : "Create account"}</h1>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <input type="email" placeholder="Email" value={email} required
          onChange={(e) => setEmail(e.target.value)} style={{ padding: 8 }} />
        <input type="password" placeholder="Password" value={password} required
          onChange={(e) => setPassword(e.target.value)} style={{ padding: 8 }} />
        <button type="submit" style={{ padding: 10 }}>
          {mode === "signin" ? "Sign in" : "Sign up"}
        </button>
      </form>
      {msg && <p>{msg}</p>}
      <p style={{ marginTop: 16 }}>
        <a href="#" onClick={(e) => { e.preventDefault(); setMode(mode === "signin" ? "signup" : "signin"); }}>
          {mode === "signin" ? "Need an account? Sign up" : "Have an account? Sign in"}
        </a>
      </p>
    </main>
  );
}
