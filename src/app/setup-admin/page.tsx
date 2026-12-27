"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function OwnerSetup() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [registered, setRegistered] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/owner-setup", { cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not check setup status.");
        if (active && data.exists) router.replace("/");
        else if (active) setChecking(false);
      })
      .catch(err => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not check setup status.");
        setChecking(false);
      });
    return () => { active = false; };
  }, [router]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/auth/owner-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, confirm_password: confirmPassword })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Owner setup failed.");
      setSuccess("Check your inbox for the verification email. You can sign in after verifying your email address.");
      setRegistered(true);
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Owner setup failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="owner-setup-screen">
      <form className="owner-setup-card" onSubmit={submit}>
        <div className="owner-setup-brand">ENTERNS LEADHUB</div>
        <div className="eyebrow">ONE-TIME ACCOUNT CREATION</div>
        <h1>Owner / Admin setup</h1>
        <p className="owner-setup-intro">Create the permanent Owner account. Email verification is required before sign-in.</p>
        {checking ? <p role="status" className="owner-setup-status">Checking setup availability…</p> : <>
          <label htmlFor="owner-email">Email address</label>
          <input id="owner-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} />
          <label htmlFor="owner-password">New password</label>
          <input id="owner-password" type={showPasswords ? "text" : "password"} autoComplete="new-password" required minLength={12} maxLength={200} value={password} onChange={event => setPassword(event.target.value)} />
          <label htmlFor="owner-confirm-password">Confirm password</label>
          <input id="owner-confirm-password" type={showPasswords ? "text" : "password"} autoComplete="new-password" required minLength={12} maxLength={200} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
          <label className="owner-setup-show">
            <input type="checkbox" checked={showPasswords} onChange={event => setShowPasswords(event.target.checked)} />
            Show passwords
          </label>
          <button className="primary full" disabled={busy || registered}>{busy ? "Creating…" : "Create Owner account"}</button>
        </>}
        {error && <p role="alert" className="owner-setup-error">{error}</p>}
        {success && <p role="status" className="owner-setup-success">{success}</p>}
      </form>
    </main>
  );
}
