"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/layout/PageHeader";
import { useAuth } from "@/components/providers";
import { Button, Card, Input } from "@/components/ui/primitives";
import { getSupabaseClient } from "@/lib/supabase";

export default function SecuritySettingsPage() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const [newPassword, setNewPassword] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setErrorMsg(null);
    if (newPassword.length < 8) {
      setErrorMsg("Password must be at least 8 characters.");
      return;
    }
    setSaving(true);
    try {
      const supabase = getSupabaseClient();
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setErrorMsg(error.message);
      } else {
        setNewPassword("");
        setStatusMsg("Password updated successfully.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update password.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile & Security"
        description="Manage your authenticated Supabase session, user ID, and password."
      />

      <Card className="max-w-2xl space-y-4 p-6">
        <h2 className="text-base font-semibold">Account Identity</h2>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-secondary">Email</p>
            <p className="mt-0.5 font-medium text-foreground">{user?.email ?? "—"}</p>
          </div>
          <div>
            <p className="text-xs text-secondary">User ID (UUID)</p>
            <p className="mt-0.5 truncate font-mono text-xs text-foreground">{user?.id ?? "—"}</p>
          </div>
        </div>
      </Card>

      <Card className="max-w-2xl space-y-4 p-6">
        <h2 className="text-base font-semibold">Change Password</h2>
        {errorMsg && (
          <p className="rounded-sm border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {errorMsg}
          </p>
        )}
        {statusMsg && (
          <p className="rounded-sm border border-success/40 bg-success/10 px-3 py-2 text-xs text-success">
            {statusMsg}
          </p>
        )}
        <form onSubmit={handlePasswordChange} className="space-y-3">
          <div>
            <label htmlFor="sec-pw" className="mb-1 block text-xs font-medium text-secondary">
              New Password
            </label>
            <Input
              id="sec-pw"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <Button type="submit" loading={saving}>
            Update Password
          </Button>
        </form>
      </Card>

      <Card className="max-w-2xl p-6">
        <h2 className="text-base font-semibold text-foreground">Session Control</h2>
        <p className="mt-1 text-xs text-secondary">
          Sign out of this browser session and clear cached workspace state.
        </p>
        <Button
          variant="danger"
          size="sm"
          className="mt-4"
          onClick={async () => {
            await signOut();
            router.push("/login");
          }}
        >
          Sign Out
        </Button>
      </Card>
    </div>
  );
}
