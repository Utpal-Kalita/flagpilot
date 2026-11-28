"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/primitives";
import { supabase } from "@/lib/supabase";

const field = "h-9 w-full rounded-md border border-line bg-bg px-3 text-sm text-fg placeholder:text-faint focus:border-accent/60 focus:outline-none";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [msg, setMsg] = useState("");
  const [pending, setPending] = useState(false);
  const router = useRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) {
      setMsg("Sign-in is not configured on this deployment (NEXT_PUBLIC_SUPABASE_* is missing). The sandbox workspace still works.");
      return;
    }
    setPending(true);
    const res = mode === "signin"
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });
    setPending(false);
    if (res.error) setMsg(res.error.message);
    else if (res.data.session) {
      try { window.localStorage.setItem("fp.source", JSON.stringify("live")); } catch { /* ignore */ }
      router.push("/app");
    } else setMsg("Check your email to confirm your account, then sign in.");
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4">
      <div className="w-full max-w-[360px]">
        <Link href="/app" className="mb-8 inline-flex items-center gap-1.5 text-xs text-muted hover:text-fg"><ArrowLeft className="size-3.5" />Back to sandbox</Link>
        <div className="mb-6 flex items-center gap-2.5"><Logo /><span className="text-[15px] font-semibold">FlagPilot</span></div>
        <h1 className="text-lg font-semibold">{mode === "signin" ? "Sign in to your live workspace" : "Create your account"}</h1>
        <p className="mt-1 text-[13px] text-muted">Live mode reads your flags, rollouts and incidents from the FlagPilot backend and Flagsmith.</p>
        <form onSubmit={submit} className="mt-6 space-y-3">
          <label className="block text-xs font-medium text-muted">Email
            <input className={`${field} mt-1.5`} type="email" autoComplete="email" value={email} required onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block text-xs font-medium text-muted">Password
            <input className={`${field} mt-1.5`} type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} required onChange={(e) => setPassword(e.target.value)} />
          </label>
          <Button type="submit" variant="primary" size="lg" className="w-full" loading={pending}>{mode === "signin" ? "Sign in" : "Create account"}</Button>
        </form>
        {msg && <p role="alert" className="mt-3 rounded-md border border-bad/30 bg-bad/[0.07] px-3 py-2 text-xs text-[#fca5a5]">{msg}</p>}
        <button className="mt-4 text-xs text-accent hover:underline" onClick={() => { setMsg(""); setMode(mode === "signin" ? "signup" : "signin"); }}>
          {mode === "signin" ? "Need an account? Sign up" : "Have an account? Sign in"}
        </button>
      </div>
    </main>
  );
}
