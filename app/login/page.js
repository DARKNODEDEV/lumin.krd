"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../supabase";
import Logo from "../../components/Logo";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setMsg("");
    setError("");

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setError("Password must be between 8 and 128 characters.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: mode === "login" ? "login" : "signup",
          email: cleanEmail,
          password,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Authentication failed.");
      if (!data.session) {
        setMsg(data.message || "Check your email to continue.");
        return;
      }

      const { error: sessionError } = await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (sessionError) throw sessionError;
      router.replace("/");
    } catch (requestError) {
      setError(requestError.message || "Authentication failed. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function continueWithGoogle() {
    setError("");
    setMsg("");
    setLoading(true);
    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "google" }),
      });
      const data = await response.json();
      if (!response.ok || !data.url) {
        throw new Error(data.error || "Google sign-in is unavailable.");
      }
      window.location.assign(data.url);
    } catch (requestError) {
      setError(requestError.message || "Google sign-in is unavailable.");
      setLoading(false);
    }
  }

  return (
    <main className="auth">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-mark"><Logo size={54} /></div>
        <p className="eyebrow">VX // SECURE ACCESS</p>
        <h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="auth-subtitle">
          {mode === "login" ? "Sign in to continue to your workspace." : "Start with a free account."}
        </p>

        <label className="field-label" htmlFor="email">Email</label>
        <input
          id="email"
          className="auth-input"
          type="email"
          autoComplete="email"
          maxLength={254}
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
        />
        <label className="field-label" htmlFor="password">Password</label>
        <div className="password-field">
          <input
            id="password"
            className="auth-input"
            type={showPassword ? "text" : "password"}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            minLength={8}
            maxLength={128}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="At least 8 characters"
          />
          <button type="button" className="password-toggle" onClick={() => setShowPassword(!showPassword)}>
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>

        {error && <div className="auth-alert error" role="alert">{error}</div>}
        {msg && <div className="auth-alert success" role="status">{msg}</div>}

        <button className="auth-submit" type="submit" disabled={loading}>
          {loading ? <><span className="small-spinner" /> Please wait…</> : mode === "login" ? "Sign In" : "Create Account"}
        </button>
        <div className="auth-divider"><span>OR</span></div>
        <button className="google-button" type="button" onClick={continueWithGoogle} disabled={loading}>
          <span className="google-g" aria-hidden="true">G</span>
          Continue with Google
        </button>
        <p className="auth-switch">
          {mode === "login" ? "New here?" : "Already have an account?"}{" "}
          <button type="button" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); setMsg(""); }}>
            {mode === "login" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </form>
    </main>
  );
}
