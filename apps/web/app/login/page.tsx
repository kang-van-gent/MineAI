"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { Preferences } from "@/components/preferences";
import { ErrorBox, Field, useAction } from "@/components/ui";
import { useT } from "@/lib/prefs";

export default function LoginPage() {
  const tr = useT();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const a = useAction({ quiet: true });
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <form
        className="card w-full max-w-sm space-y-3 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await a.run(() => api("/v1/auth/login", { method: "POST", body: { email, password } }));
          if (ok) router.replace("/");
        }}
      >
        <h1 className="text-xl font-black">{tr("AI Company OS")}</h1>
        <p className="text-sm opacity-70">{tr("Owner sign-in")}</p>
        <Field label={tr("Email")}><input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
        <Field label={tr("Password")}><input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
        <ErrorBox error={a.error} />
        <button className="btn btn-primary w-full" disabled={a.pending}>{a.pending ? tr("Signing in…") : tr("Sign in")}</button>
        <Preferences className="justify-center pt-2" />
      </form>
    </div>
  );
}
