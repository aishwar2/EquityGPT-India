"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Sun,
  User,
  UserPlus,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

export function LoginGate({ initialMode = "login" }: { initialMode?: "login" | "register" }) {
  const { theme, toggleTheme, setAuth } = useAppStore();
  const [mode, setMode] = useState<"login" | "register">(initialMode);

  // Login form state
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Registration + OTP state
  const [regStep, setRegStep] = useState<"details" | "otp" | "pending">("details");
  const [regFullName, setRegFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [otpCopied, setOtpCopied] = useState(false);
  const [inputOtpCopied, setInputOtpCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
    setError(null);
  }, [initialMode]);

  function switchMode(nextMode: "login" | "register") {
    setMode(nextMode);
    setError(null);
    setStatusMessage(null);
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError("Please enter both username/email and password.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await marketApi.login(trimmedUser, password);
      setAuth(res.access_token, res.refresh_token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const cleanName = regFullName.trim();
    const cleanEmail = regEmail.trim();
    if (!cleanName || !cleanEmail || regPassword.length < 8) {
      setError("Please enter your full name, valid email, and a password of at least 8 characters.");
      return;
    }

    setLoading(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await marketApi.requestRegisterOtp(cleanEmail, cleanName, regPassword);
      setDevOtpHint(res.dev_otp || null);
      setOtpCopied(false);
      setInputOtpCopied(false);
      setStatusMessage(res.message);
      setRegStep("otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send OTP");
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyOtp(value: string, source: "preview" | "input") {
    if (!value) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      }
      if (source === "preview") {
        setOtpCopied(true);
        setTimeout(() => setOtpCopied(false), 2000);
      } else {
        setInputOtpCopied(true);
        setTimeout(() => setInputOtpCopied(false), 2000);
      }
    } catch {
      // ignore clipboard errors on restricted contexts
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    const cleanOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Please enter the 6-digit OTP sent to your email.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await marketApi.verifyRegisterOtp(regEmail.trim(), cleanOtp);
      setStatusMessage(res.message);
      setDevOtpHint(null);
      setRegStep("pending");
    } catch (err) {
      setError(err instanceof Error ? err.message : "OTP verification failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-background gradient-mesh text-foreground flex flex-col items-center justify-center p-4 sm:p-6 relative">
      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
        <Button
          variant="outline"
          size="icon"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
        >
          {theme === "dark" ? (
            <Sun className="h-4 w-4 text-amber-400" />
          ) : (
            <Moon className="h-4 w-4" />
          )}
        </Button>
      </div>

      <div className="glass-card w-full max-w-md rounded-2xl p-6 sm:p-7 space-y-5 shadow-2xl">
        {/* Brand Header */}
        <div className="text-center space-y-2 border-b border-border pb-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/25">
            <Activity className="h-6 w-6 stroke-[2.5]" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-wider uppercase text-foreground">
              MARKETMITRA AI
            </h1>
            <p className="text-xs font-semibold tracking-wide text-emerald-600 dark:text-emerald-400">
              Indian Stock Market Intelligence
            </p>
          </div>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-secondary/40 p-1">
          <button
            type="button"
            onClick={() => switchMode("login")}
            className={cn(
              "rounded-lg py-2 text-xs font-semibold transition-all",
              mode === "login"
                ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchMode("register")}
            className={cn(
              "rounded-lg py-2 text-xs font-semibold transition-all",
              mode === "register"
                ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            New User Register
          </button>
        </div>

        {/* Developer & Market Risk Disclaimer */}
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs space-y-1.5">
          <p className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Developed by Aishwar
          </p>
          <p className="leading-relaxed text-amber-950/90 dark:text-amber-200/90">
            Market investments are subject to risk. Please perform your own research before
            investing. The owner is not responsible for any financial or trading losses.
          </p>
        </div>

        {mode === "login" ? (
          <>
            <form onSubmit={handleLoginSubmit} className="space-y-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-username"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Username or Email
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="login-username"
                    type="text"
                    placeholder="Enter username or approved email"
                    autoComplete="username"
                    className="pl-9"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    className="pl-9 pr-10"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-2.5 rounded-md p-1 text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
                >
                  {error}
                </p>
              )}

              <Button type="submit" className="w-full font-bold tracking-wider uppercase" disabled={loading}>
                {loading ? "Authenticating..." : "Login"}
              </Button>
            </form>

            <p className="text-center text-xs text-muted-foreground pt-1">
              New to MarketMitra AI?{" "}
              <Link
                href="/register"
                onClick={(e) => {
                  e.preventDefault();
                  switchMode("register");
                }}
                className="font-semibold text-emerald-400 hover:underline"
              >
                Register with Email OTP
              </Link>
            </p>
          </>
        ) : regStep === "details" ? (
          <form onSubmit={handleRequestOtp} className="space-y-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="reg-fullname"
                className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Full Name
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="reg-fullname"
                  type="text"
                  placeholder="Enter your full name"
                  autoComplete="name"
                  className="pl-9"
                  value={regFullName}
                  onChange={(e) => setRegFullName(e.target.value)}
                  minLength={2}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-email"
                className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="reg-email"
                  type="email"
                  placeholder="you@example.com"
                  autoComplete="email"
                  className="pl-9"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-password"
                className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Create Password (Min 8 chars)
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="reg-password"
                  type={showRegPassword ? "text" : "password"}
                  placeholder="Choose a strong password"
                  autoComplete="new-password"
                  className="pl-9 pr-10"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  minLength={8}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowRegPassword((prev) => !prev)}
                  className="absolute right-2.5 top-2.5 rounded-md p-1 text-muted-foreground hover:text-foreground"
                  aria-label={showRegPassword ? "Hide password" : "Show password"}
                >
                  {showRegPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
              >
                {error}
              </p>
            )}

            <Button type="submit" className="w-full font-bold tracking-wide" disabled={loading}>
              <UserPlus className="h-4 w-4" />
              {loading ? "Sending OTP..." : "Send OTP to Email"}
            </Button>

            <p className="text-center text-[11px] text-muted-foreground">
              After verifying your email OTP, kindly wait for validation and approval from Aishwar.
            </p>
          </form>
        ) : regStep === "otp" ? (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            {statusMessage && (
              <p className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                {statusMessage}
              </p>
            )}

            {devOtpHint && (
              <div className="rounded-2xl border-2 border-dashed border-emerald-500/45 bg-gradient-to-br from-emerald-500/10 via-cyan-500/10 to-blue-500/10 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    Verification OTP (Dev Preview)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyOtp(devOtpHint, "preview")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-background/90 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 transition-colors"
                  >
                    {otpCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy OTP
                      </>
                    )}
                  </button>
                </div>
                <div className="rounded-xl border border-border bg-background/90 py-2.5 text-center font-mono text-3xl sm:text-4xl font-black tracking-[0.35em] text-emerald-700 dark:text-emerald-300 select-all">
                  {devOtpHint}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="reg-otp"
                  className="block text-xs sm:text-sm font-bold uppercase tracking-wider text-foreground"
                >
                  Enter 6-Digit Email OTP
                </label>
                {otpCode && (
                  <button
                    type="button"
                    onClick={() => handleCopyOtp(otpCode, "input")}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary/70 px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-secondary transition-colors"
                  >
                    {inputOtpCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                )}
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <Input
                  id="reg-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••••"
                  className="h-14 sm:h-14 pl-11 pr-4 font-mono text-2xl sm:text-3xl font-black tracking-[0.42em] text-center"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  required
                />
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400"
              >
                {error}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full text-base font-bold" disabled={loading}>
              {loading ? "Verifying OTP..." : "Verify OTP & Submit for Approval"}
            </Button>

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => {
                  setRegStep("details");
                  setError(null);
                  setOtpCode("");
                }}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Edit details
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleRequestOtp()}
                className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline disabled:opacity-50"
              >
                Resend OTP
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-400 mx-auto" />
              <h2 className="text-base font-bold text-foreground">Email Verified!</h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {statusMessage ||
                  "Kindly wait for validation and approval from Aishwar before access is granted."}
              </p>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[11px] font-semibold text-amber-400">
                <Clock className="h-3.5 w-3.5" />
                Waiting for Approval from Aishwar
              </div>
            </div>

            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={() => {
                setRegStep("details");
                setRegFullName("");
                setRegEmail("");
                setRegPassword("");
                setOtpCode("");
                switchMode("login");
              }}
            >
              Back to Login
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
