"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Search,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { marketApi } from "@/lib/api";
import type { AdminUserItem, AIModelOption } from "@/lib/types";
import { formatUserHandle } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

export default function AdminUsersPage() {
  const { user } = useAppStore();
  const isPrimaryAdmin = Boolean(
    user?.is_admin && user?.email?.trim().toLowerCase() === "aishwar"
  );

  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [stats, setStats] = useState({ total: 0, active_count: 0, admin_count: 0 });
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newModel, setNewModel] = useState<AIModelOption>("gemini");
  const [newRisk, setNewRisk] = useState<"conservative" | "moderate" | "aggressive">("moderate");
  const [newIsActive, setNewIsActive] = useState(true);
  const [creating, setCreating] = useState(false);

  // Edit / Password reset modal state
  const [editingUser, setEditingUser] = useState<AdminUserItem | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editModel, setEditModel] = useState<AIModelOption>("gemini");
  const [editRisk, setEditRisk] = useState<"conservative" | "moderate" | "aggressive">("moderate");
  const [savingEdit, setSavingEdit] = useState(false);

  // SMTP Configuration state
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [smtpFrom, setSmtpFrom] = useState("");
  const [smtpUseTls, setSmtpUseTls] = useState(true);
  const [smtpHasPassword, setSmtpHasPassword] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpSource, setSmtpSource] = useState("unconfigured");
  const [savingSmtp, setSavingSmtp] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [testingSmtp, setTestingSmtp] = useState(false);

  const loadAdminData = useCallback(async () => {
    if (!isPrimaryAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [usersRes, smtpRes] = await Promise.all([
        marketApi.listAdminUsers(),
        marketApi.getSmtpConfig(),
      ]);
      setUsers(usersRes.items);
      setStats({
        total: usersRes.total,
        active_count: usersRes.active_count,
        admin_count: usersRes.admin_count,
      });
      setSmtpHost(smtpRes.smtp_host || "");
      setSmtpPort(String(smtpRes.smtp_port || 587));
      setSmtpUser(smtpRes.smtp_user || "");
      setSmtpFrom(smtpRes.smtp_from || "");
      setSmtpUseTls(smtpRes.smtp_use_tls);
      setSmtpHasPassword(smtpRes.has_password);
      setSmtpConfigured(smtpRes.configured);
      setSmtpSource(smtpRes.source);
      if (smtpRes.smtp_user && !testEmail) {
        setTestEmail(smtpRes.smtp_user);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin console");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPrimaryAdmin]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.full_name.toLowerCase().includes(q)
    );
  }, [users, search]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const created = await marketApi.createAdminUser({
        username: newUsername.trim(),
        full_name: newFullName.trim(),
        password: newPassword,
        preferred_model: newModel,
        risk_profile: newRisk,
        is_active: newIsActive,
        is_admin: false,
      });
      setNotice(`Authorized user '${created.email}' created.`);
      setNewUsername("");
      setNewFullName("");
      setNewPassword("");
      setNewIsActive(true);
      setShowCreateForm(false);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create user");
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(target: AdminUserItem) {
    setBusyId(target.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await marketApi.updateAdminUser(target.id, {
        is_active: !target.is_active,
      });
      setNotice(
        `User '${updated.email}' is now ${updated.is_active ? "Active (Approved)" : "Suspended"}.`
      );
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user status");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteUser(target: AdminUserItem) {
    if (!window.confirm(`Delete user '${target.email}' and all their saved portfolio/watchlist data?`)) {
      return;
    }
    setBusyId(target.id);
    setError(null);
    setNotice(null);
    try {
      await marketApi.deleteAdminUser(target.id);
      setNotice(`Deleted user '${target.email}'.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete user");
    } finally {
      setBusyId(null);
    }
  }

  function openEditModal(target: AdminUserItem) {
    setEditingUser(target);
    setEditFullName(target.full_name);
    setEditPassword("");
    setEditModel(target.preferred_model);
    setEditRisk(target.risk_profile);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await marketApi.updateAdminUser(editingUser.id, {
        full_name: editFullName.trim(),
        preferred_model: editModel,
        risk_profile: editRisk,
        ...(editPassword ? { password: editPassword } : {}),
      });
      setNotice(`Updated account '${updated.email}'.`);
      setEditingUser(null);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleSaveSmtp(e: React.FormEvent) {
    e.preventDefault();
    setSavingSmtp(true);
    setError(null);
    setNotice(null);
    try {
      const res = await marketApi.updateSmtpConfig({
        smtp_host: smtpHost.trim(),
        smtp_port: Number(smtpPort) || 587,
        smtp_user: smtpUser.trim(),
        ...(smtpPassword ? { smtp_password: smtpPassword } : {}),
        smtp_from: (smtpFrom || smtpUser || "noreply@marketmitra.ai").trim(),
        smtp_use_tls: smtpUseTls,
      });
      setSmtpConfigured(res.configured);
      setSmtpHasPassword(res.has_password);
      setSmtpSource(res.source);
      setSmtpPassword("");
      setNotice("SMTP email service settings saved. Registration OTPs & EOD alerts will now use this SMTP server.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save SMTP configuration");
    } finally {
      setSavingSmtp(false);
    }
  }

  async function handleTestSmtp() {
    if (!testEmail.trim()) {
      setError("Please enter a recipient email address to send a test email.");
      return;
    }
    setTestingSmtp(true);
    setError(null);
    setNotice(null);
    try {
      const res = await marketApi.testSmtpConfig(testEmail.trim());
      setNotice(`Test email sent via SMTP to ${res.recipient_email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "SMTP test email failed");
    } finally {
      setTestingSmtp(false);
    }
  }

  if (!isPrimaryAdmin) {
    return (
      <Card className="max-w-xl mx-auto border-rose-500/30 space-y-2">
        <div className="flex items-center gap-2 text-rose-400 font-semibold">
          <ShieldAlert className="h-5 w-5" />
          Primary Administrator Access Only
        </div>
        <p className="text-sm text-muted-foreground">
          The Admin Console is strictly restricted to the primary administrator account (aishwar).
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-sky-600 dark:text-sky-400" />
            Admin Control Center
          </h1>
          <p className="text-sm text-muted-foreground">
            Exclusive to Aishwar · Approve email-verified users, manage access, and configure live SMTP email delivery.
          </p>
        </div>

        <Button
          onClick={() => setShowCreateForm((prev) => !prev)}
          className="w-full sm:w-auto"
        >
          <UserPlus className="h-4 w-4" />
          {showCreateForm ? "Close Form" : "Add Authorized User"}
        </Button>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <Card>
          <p className="text-[11px] sm:text-xs text-muted-foreground flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-blue-400" />
            Total Users
          </p>
          <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono">{stats.total}</p>
        </Card>
        <Card>
          <p className="text-[11px] sm:text-xs text-muted-foreground flex items-center gap-1.5">
            <UserCheck className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            Active Access
          </p>
          <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono text-sky-600 dark:text-sky-400">
            {stats.active_count}
          </p>
        </Card>
        <Card>
          <p className="text-[11px] sm:text-xs text-muted-foreground flex items-center gap-1.5">
            <Mail className="h-3.5 w-3.5 text-amber-400" />
            SMTP Mail
          </p>
          <p className="mt-1.5 text-sm sm:text-base font-bold font-mono text-amber-400">
            {smtpConfigured ? "Live SMTP" : "Dev Preview"}
          </p>
        </Card>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-400">
          {error}
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-800 dark:text-sky-300">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
          <span>{notice}</span>
        </div>
      )}

      {/* SMTP Email Service Configuration */}
      <Card className="border-blue-500/25 space-y-4">
        <CardHeader className="mb-0 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-blue-400" />
            <CardTitle className="text-base">SMTP Email Service Configuration</CardTitle>
          </div>
          <Badge
            tone={
              smtpConfigured
                ? "border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                : "border-amber-500/30 bg-amber-500/15 text-amber-400"
            }
          >
            {smtpConfigured ? `Active (${smtpSource})` : "Not Configured (Dev Preview)"}
          </Badge>
        </CardHeader>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Quick Presets:</span>
          <button
            type="button"
            onClick={() => {
              setSmtpHost("smtp.gmail.com");
              setSmtpPort("587");
              setSmtpUseTls(true);
            }}
            className="rounded-lg border border-border bg-secondary/50 px-2.5 py-1 font-medium hover:border-sky-500/40"
          >
            Gmail (587 STARTTLS)
          </button>
          <button
            type="button"
            onClick={() => {
              setSmtpHost("smtp.gmail.com");
              setSmtpPort("465");
              setSmtpUseTls(false);
            }}
            className="rounded-lg border border-border bg-secondary/50 px-2.5 py-1 font-medium hover:border-sky-500/40"
          >
            Gmail SSL (465)
          </button>
          <button
            type="button"
            onClick={() => {
              setSmtpHost("smtp-relay.brevo.com");
              setSmtpPort("587");
              setSmtpUseTls(true);
            }}
            className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-500/20"
          >
            Brevo (Free 300/day · 587)
          </button>
          <button
            type="button"
            onClick={() => {
              setSmtpHost("smtp.office365.com");
              setSmtpPort("587");
              setSmtpUseTls(true);
            }}
            className="rounded-lg border border-border bg-secondary/50 px-2.5 py-1 font-medium hover:border-sky-500/40"
          >
            Outlook / M365
          </button>
        </div>

        <form onSubmit={handleSaveSmtp} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4">
              <label className="text-[11px] font-medium text-muted-foreground">SMTP Host</label>
              <Input
                placeholder="smtp.gmail.com"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-[11px] font-medium text-muted-foreground">Port</label>
              <Input
                type="number"
                placeholder="587"
                value={smtpPort}
                onChange={(e) => setSmtpPort(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-3">
              <label className="text-[11px] font-medium text-muted-foreground">
                SMTP Username / Email
              </label>
              <Input
                placeholder="you@gmail.com"
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
              />
            </div>
            <div className="sm:col-span-3">
              <label className="text-[11px] font-medium text-muted-foreground">
                {smtpHasPassword ? "App Password (saved — blank keeps)" : "SMTP Password / App Password"}
              </label>
              <Input
                type="password"
                placeholder={smtpHasPassword ? "••••••••••••" : "16-char Gmail App Password"}
                value={smtpPassword}
                onChange={(e) => setSmtpPassword(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label className="text-[11px] font-medium text-muted-foreground">From Address</label>
              <Input
                type="email"
                placeholder="you@gmail.com"
                value={smtpFrom}
                onChange={(e) => setSmtpFrom(e.target.value)}
              />
            </div>
            <label className="sm:col-span-3 flex items-center gap-2 rounded-xl border border-border bg-background/40 px-3 h-11 sm:h-10 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={smtpUseTls}
                onChange={(e) => setSmtpUseTls(e.target.checked)}
                className="h-4 w-4 accent-sky-500"
              />
              Use STARTTLS
            </label>
            <div className="sm:col-span-4 flex justify-end">
              <Button type="submit" disabled={savingSmtp} className="w-full">
                {savingSmtp ? "Saving SMTP..." : "Save SMTP Settings"}
              </Button>
            </div>
          </div>
        </form>

        <div className="pt-2 border-t border-border/60 flex flex-col sm:flex-row gap-2 sm:items-center">
          <Input
            type="email"
            placeholder="Test recipient email (e.g., friend@gmail.com)"
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            className="sm:max-w-xs"
          />
          <Button
            type="button"
            variant="secondary"
            disabled={testingSmtp || !smtpConfigured}
            onClick={handleTestSmtp}
          >
            <Send className="h-3.5 w-3.5" />
            {testingSmtp ? "Sending Test..." : "Send Test Email"}
          </Button>
        </div>
      </Card>

      {/* Create Authorized User Panel */}
      {showCreateForm && (
        <Card className="border-sky-500/30 space-y-4">
          <CardHeader className="mb-0">
            <CardTitle className="text-base">Provision Authorized Account</CardTitle>
          </CardHeader>
          <form onSubmit={handleCreateUser} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-medium text-muted-foreground">
                  Username / Approved Email
                </label>
                <Input
                  placeholder="e.g., priya.sharma"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-muted-foreground">Full Name</label>
                <Input
                  placeholder="e.g., Priya Sharma"
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-muted-foreground">
                  Password (min 8 chars)
                </label>
                <div className="relative">
                  <Input
                    type={showNewPassword ? "text" : "password"}
                    placeholder="Enter strong password"
                    className="pr-10"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={8}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((p) => !p)}
                    className="absolute right-2.5 top-2.5 rounded-md p-1 text-muted-foreground hover:text-foreground"
                    aria-label={showNewPassword ? "Hide password" : "Show password"}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="text-[11px] font-medium text-muted-foreground">AI Model</label>
                <select
                  value={newModel}
                  onChange={(e) => setNewModel(e.target.value as AIModelOption)}
                  className="h-11 sm:h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-base sm:text-sm"
                >
                  <option value="gemini">Gemini 3.5 AI</option>
                  <option value="llama3.2">Llama 3.2</option>
                  <option value="qwen2.5">Qwen 2.5</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-medium text-muted-foreground">Risk Profile</label>
                <select
                  value={newRisk}
                  onChange={(e) =>
                    setNewRisk(e.target.value as "conservative" | "moderate" | "aggressive")
                  }
                  className="h-11 sm:h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-base sm:text-sm"
                >
                  <option value="conservative">Conservative</option>
                  <option value="moderate">Moderate</option>
                  <option value="aggressive">Aggressive</option>
                </select>
              </div>
              <label className="col-span-2 sm:col-span-1 flex items-center gap-2 rounded-xl border border-border bg-background/40 px-3 h-11 sm:h-10 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsActive}
                  onChange={(e) => setNewIsActive(e.target.checked)}
                  className="h-4 w-4 accent-sky-500"
                />
                Active Access
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowCreateForm(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={creating}>
                {creating ? "Creating..." : "Create Authorized User"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* User Directory */}
      <Card className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-base">Authorized User Directory</CardTitle>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Filter by username or name..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <div className="h-52 rounded-xl bg-secondary/40 animate-pulse" />
        ) : filteredUsers.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            No matching users found.
          </p>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="space-y-3 md:hidden">
              {filteredUsers.map((u) => {
                const isSelf = u.id === user?.id;
                const isRowAdmin = u.email.toLowerCase() === "aishwar";
                return (
                  <div
                    key={u.id}
                    className="rounded-xl border border-border/80 bg-background/40 p-3.5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-sm">{u.full_name}</span>
                          {isSelf && <Badge>You</Badge>}
                        </div>
                        <p className="text-xs font-mono text-muted-foreground truncate">
                          {formatUserHandle(u.email)}
                        </p>
                      </div>
                      <div className="flex flex-wrap justify-end gap-1">
                        <Badge
                          tone={
                            u.is_active
                              ? "border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                              : u.email_verified
                                ? "border-amber-500/30 bg-amber-500/15 text-amber-400"
                                : "border-rose-500/30 bg-rose-500/15 text-rose-400"
                          }
                        >
                          {u.is_active ? "Active" : u.email_verified ? "Pending Approval" : "Suspended"}
                        </Badge>
                        {isRowAdmin && (
                          <Badge tone="border-amber-500/30 bg-amber-500/15 text-amber-400">
                            Admin
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Model: {u.preferred_model}</span>
                      <span className="capitalize">Risk: {u.risk_profile}</span>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-2 border-t border-border/60">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openEditModal(u)}
                        className="flex-1"
                      >
                        <KeyRound className="h-3.5 w-3.5" /> Edit / Reset
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isSelf || busyId === u.id}
                        onClick={() => handleToggleActive(u)}
                      >
                        {u.is_active ? (
                          <>
                            <UserX className="h-3.5 w-3.5 text-rose-400" /> Suspend
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" /> Approve
                          </>
                        )}
                      </Button>
                      {!isSelf && !isRowAdmin && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === u.id}
                          onClick={() => handleDeleteUser(u)}
                          aria-label={`Delete ${u.email}`}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="pb-2.5 font-medium">User</th>
                    <th className="pb-2.5 font-medium">Role</th>
                    <th className="pb-2.5 font-medium">Status</th>
                    <th className="pb-2.5 font-medium">AI / Risk</th>
                    <th className="pb-2.5 font-medium">Created</th>
                    <th className="pb-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === user?.id;
                    const isRowAdmin = u.email.toLowerCase() === "aishwar";
                    return (
                      <tr key={u.id} className="hover:bg-secondary/35">
                        <td className="py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground">{u.full_name}</span>
                            {isSelf && <Badge>Current</Badge>}
                          </div>
                          <p className="text-xs font-mono text-muted-foreground">
                            {formatUserHandle(u.email)}
                          </p>
                        </td>
                        <td className="py-3">
                          <Badge
                            tone={
                              isRowAdmin
                                ? "border-amber-500/30 bg-amber-500/15 text-amber-400"
                                : "border-border bg-secondary/70 text-muted-foreground"
                            }
                          >
                            {isRowAdmin ? "Primary Admin" : "User"}
                          </Badge>
                        </td>
                        <td className="py-3">
                          <Badge
                            tone={
                              u.is_active
                                ? "border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                : u.email_verified
                                  ? "border-amber-500/30 bg-amber-500/15 text-amber-400"
                                  : "border-rose-500/30 bg-rose-500/15 text-rose-400"
                            }
                          >
                            {u.is_active ? "Active" : u.email_verified ? "Pending Approval" : "Suspended"}
                          </Badge>
                        </td>
                        <td className="py-3 text-xs text-muted-foreground">
                          <span className="font-mono">{u.preferred_model}</span> ·{" "}
                          <span className="capitalize">{u.risk_profile}</span>
                        </td>
                        <td className="py-3 text-xs font-mono text-muted-foreground">
                          {u.created_at ? new Date(u.created_at).toLocaleDateString("en-IN") : "-"}
                        </td>
                        <td className="py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => openEditModal(u)}
                            >
                              <KeyRound className="h-3.5 w-3.5" /> Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isSelf || busyId === u.id}
                              onClick={() => handleToggleActive(u)}
                            >
                              {u.is_active ? "Suspend" : "Approve"}
                            </Button>
                            <button
                              onClick={() => handleDeleteUser(u)}
                              disabled={isSelf || isRowAdmin || busyId === u.id}
                              className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-30 disabled:pointer-events-none"
                              title={
                                isSelf || isRowAdmin
                                  ? "Primary admin cannot be deleted"
                                  : `Delete ${u.email}`
                              }
                              aria-label={`Delete ${u.email}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {/* Edit / Password Reset Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="glass-card relative w-full max-w-md rounded-2xl p-5 sm:p-6 space-y-4">
            <button
              onClick={() => setEditingUser(null)}
              className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
              aria-label="Close edit modal"
            >
              <X className="h-4 w-4" />
            </button>

            <div>
              <h2 className="text-lg font-bold">Edit User Account</h2>
              <p className="text-xs font-mono text-muted-foreground">
                {formatUserHandle(editingUser.email)}
              </p>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="text-[11px] font-medium text-muted-foreground">Full Name</label>
                <Input
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted-foreground">
                  New Password (leave blank to keep unchanged)
                </label>
                <Input
                  type="password"
                  placeholder="Min 8 characters"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  minLength={editPassword ? 8 : undefined}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground">AI Model</label>
                  <select
                    value={editModel}
                    onChange={(e) => setEditModel(e.target.value as AIModelOption)}
                    className="h-11 sm:h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-base sm:text-sm"
                  >
                    <option value="gemini">Gemini 3.5 AI</option>
                    <option value="llama3.2">Llama 3.2</option>
                    <option value="qwen2.5">Qwen 2.5</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground">
                    Risk Profile
                  </label>
                  <select
                    value={editRisk}
                    onChange={(e) =>
                      setEditRisk(e.target.value as "conservative" | "moderate" | "aggressive")
                    }
                    className="h-11 sm:h-10 w-full rounded-xl border border-border bg-background/70 px-3 text-base sm:text-sm"
                  >
                    <option value="conservative">Conservative</option>
                    <option value="moderate">Moderate</option>
                    <option value="aggressive">Aggressive</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setEditingUser(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={savingEdit}>
                  {savingEdit ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
