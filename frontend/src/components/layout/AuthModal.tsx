"use client";

import React, { useState } from "react";
import { Lock, Mail, Sparkles, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";

export function AuthModal() {
  const { authModalOpen, setAuthModalOpen, setAuth } = useAppStore();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!authModalOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res =
        mode === "login"
          ? await marketApi.login(email, password)
          : await marketApi.register(email, fullName, password);
      setAuth(res.access_token, res.refresh_token, res.user);
      setAuthModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleDemo() {
    setLoading(true);
    setError(null);
    try {
      const res = await marketApi.demoLogin();
      setAuth(res.access_token, res.refresh_token, res.user);
      setAuthModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo login failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setLoading(true);
    setError(null);
    try {
      const res = await marketApi.googleAuth(
        email || "investor.google@marketmitra.ai",
        fullName || "Google Investor"
      );
      setAuth(res.access_token, res.refresh_token, res.user);
      setAuthModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google OAuth failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="glass-card relative w-full max-w-md rounded-2xl p-6">
        <button
          onClick={() => setAuthModalOpen(false)}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
          aria-label="Close modal"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-400">
            <Sparkles className="h-3.5 w-3.5" />
            MarketMitra AI Account
          </div>
          <h2 className="mt-3 text-xl font-bold text-foreground">
            {mode === "login" ? "Sign in to your terminal" : "Create your investor account"}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Sync portfolios, watchlists, and personalized AI advisor context.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "register" && (
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Full Name (e.g., Priya Sharma)"
                className="pl-9"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>
          )}
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              type="email"
              placeholder="Email address"
              className="pl-9"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              type="password"
              placeholder="Password (min 8 chars)"
              className="pl-9"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
              {error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Authenticating..." : mode === "login" ? "Sign In with JWT" : "Create Account"}
          </Button>
        </form>

        <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
          <div className="h-px flex-1 bg-border" />
          OR
          <div className="h-px flex-1 bg-border" />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Button type="button" variant="secondary" onClick={handleGoogle} disabled={loading}>
            Continue with Google
          </Button>
          <Button type="button" variant="outline" onClick={handleDemo} disabled={loading}>
            Demo Investor
          </Button>
        </div>

        <p className="mt-4 text-center text-xs text-muted-foreground">
          {mode === "login" ? "New to MarketMitra AI?" : "Already have an account?"}{" "}
          <button
            type="button"
            onClick={() => setMode(mode === "login" ? "register" : "login")}
            className="font-semibold text-emerald-400 hover:underline"
          >
            {mode === "login" ? "Register" : "Sign In"}
          </button>
        </p>
      </div>
    </div>
  );
}
