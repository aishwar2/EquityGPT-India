"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { CheckCircle2, Cpu, Moon, RefreshCw, Settings, Shield, Sun, User } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { marketApi } from "@/lib/api";
import type { MarketSyncResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

export default function SettingsPage() {
  const {
    theme,
    setTheme,
    user,
    profileImage,
    setProfileImage,
    setAuth,
    logout,
    selectedModel,
    setSelectedModel,
  } = useAppStore();
  const [riskProfile, setRiskProfile] = useState<"conservative" | "moderate" | "aggressive">(
    user?.risk_profile || "moderate"
  );
  const [health, setHealth] = useState<{
    status: string;
    database: string;
    cache: string;
    ollama: string;
    gemini?: string;
  } | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [syncInfo, setSyncInfo] = useState<{
    auto_sync_enabled: boolean;
    live_rss_enabled: boolean;
    sync_interval_seconds: number;
    last_sync: MarketSyncResult | null;
  } | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);
  const [profileImageMessage, setProfileImageMessage] = useState<string | null>(null);
  const [savingProfileImage, setSavingProfileImage] = useState(false);

  async function saveProfileImage(image: string | null) {
    setSavingProfileImage(true);
    setProfileImageMessage(null);
    try {
      if (user) {
        const updated = await marketApi.updateProfileImage(image);
        const state = useAppStore.getState();
        if (state.accessToken && state.refreshToken) {
          setAuth(state.accessToken, state.refreshToken, updated);
        }
        setProfileImage(updated.profile_image ?? null);
        setProfileImageMessage(
          image ? "Profile picture synced to your account across devices." : "Profile picture removed from your account."
        );
      } else {
        setProfileImage(image);
        setProfileImageMessage("Profile picture saved on this device. Sign in to sync it across devices.");
      }
    } catch (error) {
      setProfileImageMessage(
        error instanceof Error ? `Profile picture was not saved: ${error.message}` : "Profile picture was not saved."
      );
    } finally {
      setSavingProfileImage(false);
    }
  }

  function handleProfileImageChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
      setProfileImageMessage("Choose a PNG, JPEG, WebP, or GIF image.");
      return;
    }
    if (file.size > 1024 * 1024) {
      setProfileImageMessage("Choose an image that is 1 MB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        void saveProfileImage(reader.result);
      }
    };
    reader.onerror = () => setProfileImageMessage("Could not read that image.");
    reader.readAsDataURL(file);
  }

  useEffect(() => {
    marketApi
      .health()
      .then((h) => setHealth(h))
      .catch(() => null);
    marketApi
      .getSyncStatus()
      .then((s) => setSyncInfo(s))
      .catch(() => null);
  }, []);

  async function handleManualSync() {
    setSyncingNow(true);
    try {
      const res = await marketApi.syncMarket(true);
      setSyncInfo((prev) => ({
        auto_sync_enabled: prev?.auto_sync_enabled ?? false,
        live_rss_enabled: prev?.live_rss_enabled ?? false,
        sync_interval_seconds: prev?.sync_interval_seconds ?? 300,
        last_sync: res,
      }));
    } finally {
      setSyncingNow(false);
    }
  }

  async function savePreferences() {
    setSavedMsg(null);
    if (!user) {
      setSavedMsg("Local theme & AI model preferences saved.");
      return;
    }
    try {
      const updated = await marketApi.updatePreferences({
        preferred_model: selectedModel,
        risk_profile: riskProfile,
      });
      const state = useAppStore.getState();
      if (state.accessToken && state.refreshToken) {
        setAuth(state.accessToken, state.refreshToken, updated);
      }
      setSavedMsg("Account preferences synced to database.");
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : "Failed to save");
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Settings className="h-6 w-6 text-sky-600 dark:text-sky-400" />
          Platform Settings &amp; System Diagnostics
        </h1>
        <p className="text-sm text-muted-foreground">
          Configure UI theme, Ollama LLM engine, investor risk profile, and verify backend security/services.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="space-y-4">
          <CardHeader className="mb-0">
            <CardTitle className="text-base">Profile picture</CardTitle>
          </CardHeader>
          <div className="flex items-center gap-4">
            {profileImage ? (
              <Image
                src={profileImage}
                alt="Your profile"
                width={72}
                height={72}
                unoptimized
                className="h-[72px] w-[72px] rounded-full object-cover"
              />
            ) : (
              <div className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400">
                <User className="h-8 w-8" />
              </div>
            )}
            <div className="space-y-2">
              <label className={cn(
                "inline-flex cursor-pointer items-center rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold hover:bg-secondary/80",
                savingProfileImage && "pointer-events-none opacity-60"
              )}>
                {savingProfileImage ? "Saving..." : profileImage ? "Change picture" : "Upload picture"}
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={handleProfileImageChange} disabled={savingProfileImage} />
              </label>
              {profileImage && (
                <button
                  type="button"
                  onClick={() => void saveProfileImage(null)}
                  disabled={savingProfileImage}
                  className="ml-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Remove
                </button>
              )}
              <p className="text-[11px] text-muted-foreground">
                Image up to 1 MB · {user ? "synced across your account and devices" : "saved on this device"}
              </p>
            </div>
          </div>
          {profileImageMessage && (
            <p role="status" className="text-xs text-sky-600 dark:text-sky-400">
              {profileImageMessage}
            </p>
          )}
        </Card>

        {/* Theme & Appearance */}
        <Card className="space-y-4">
          <CardHeader className="mb-0">
            <CardTitle className="text-base">Appearance</CardTitle>
          </CardHeader>
          <p className="text-xs text-muted-foreground">
            Switch between Institutional Dark Terminal and Crisp Light Mode.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setTheme("dark")}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold transition-all",
                theme === "dark"
                  ? "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                  : "border-border hover:bg-secondary"
              )}
            >
              <Moon className="h-4 w-4" /> Dark Theme
            </button>
            <button
              onClick={() => setTheme("light")}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold transition-all",
                theme === "light"
                  ? "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                  : "border-border hover:bg-secondary"
              )}
            >
              <Sun className="h-4 w-4" /> Light Theme
            </button>
          </div>
        </Card>

        {/* AI Engine & Risk Appetite */}
        <Card className="space-y-4">
          <CardHeader className="mb-0">
            <CardTitle className="text-base flex items-center gap-2">
              <Cpu className="h-4 w-4 text-blue-400" />
              AI Advisor Engine &amp; Risk Profile
            </CardTitle>
          </CardHeader>

          <div>
            <label className="text-xs text-muted-foreground">Preferred AI Model</label>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {(
                [
                  { id: "gemini", label: "Gemini 3.5 AI" },
                  { id: "llama3.2", label: "Llama 3.2" },
                  { id: "qwen2.5", label: "Qwen 2.5" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setSelectedModel(m.id)}
                  className={cn(
                    "rounded-xl border px-3 py-2 text-xs font-semibold",
                    selectedModel === m.id
                      ? "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                      : "border-border hover:bg-secondary"
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground">Investor Risk Profile</label>
            <select
              value={riskProfile}
              onChange={(e) =>
                setRiskProfile(e.target.value as "conservative" | "moderate" | "aggressive")
              }
              className="mt-1.5 h-11 sm:h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-base sm:text-sm"
            >
              <option value="conservative">Conservative (Capital Preservation)</option>
              <option value="moderate">Moderate (Balanced Growth)</option>
              <option value="aggressive">Aggressive (High Alpha)</option>
            </select>
          </div>

          <Button size="sm" onClick={savePreferences}>
            Save Preferences
          </Button>
          {savedMsg && <p className="text-xs text-sky-600 dark:text-sky-400">{savedMsg}</p>}
        </Card>
      </div>

      {/* Account & Security Diagnostics */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="space-y-3">
          <CardHeader className="mb-0">
            <CardTitle className="text-base flex items-center gap-2">
              <User className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              Authorized Session
            </CardTitle>
          </CardHeader>
          {user && (
            <div className="space-y-2 text-sm">
              <p>
                <span className="text-muted-foreground">Name:</span> <strong>{user.full_name}</strong>
              </p>
              <p>
                <span className="text-muted-foreground">Username:</span> <strong>{user.email}</strong>
              </p>
              <p>
                <span className="text-muted-foreground">Access Policy:</span>{" "}
                <Badge className="uppercase">{user.auth_provider} · Authorized Only</Badge>
              </p>
              <div className="pt-1">
                <Button size="sm" variant="secondary" onClick={logout}>
                  Sign Out
                </Button>
              </div>
            </div>
          )}
        </Card>

        <Card className="space-y-3">
          <CardHeader className="mb-0">
            <CardTitle className="text-base flex items-center gap-2">
              <Shield className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              Infrastructure &amp; Security Health
            </CardTitle>
          </CardHeader>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">API Status</span>
              <Badge tone="bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30">
                {health?.status || "checking..."}
              </Badge>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Database Engine</span>
              <span className="font-mono font-semibold">{health?.database || "..."}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Cache Layer</span>
              <span className="font-mono font-semibold">{health?.cache || "..."}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Gemini Cloud AI</span>
              <span className="font-mono font-semibold">{health?.gemini || "..."}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Ollama LLM Runtime</span>
              <span className="font-mono font-semibold">{health?.ollama || "..."}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Auto Live Sync</span>
              <span className="font-mono font-semibold">
                {syncInfo?.auto_sync_enabled
                  ? `Every ${syncInfo.sync_interval_seconds}s`
                  : "On-Demand / Snapshot"}
              </span>
            </div>
            <div className="pt-1 flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {syncInfo?.last_sync
                  ? `Last: ${syncInfo.last_sync.stocks_updated} stocks, ${syncInfo.last_sync.news_added} news`
                  : "Yahoo Finance .NS + ET/MC RSS"}
              </span>
              <Button size="sm" variant="secondary" onClick={handleManualSync} disabled={syncingNow}>
                <RefreshCw className={cn("h-3.5 w-3.5", syncingNow && "animate-spin")} />
                {syncingNow ? "Syncing..." : "Sync Now"}
              </Button>
            </div>
            <div className="pt-2 border-t border-border text-[11px] text-muted-foreground flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              JWT · Bcrypt · CSRF Double-Submit · CSP · Rate Limiter Active
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
