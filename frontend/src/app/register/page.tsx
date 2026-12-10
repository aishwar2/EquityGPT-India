"use client";

import React from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAppStore } from "@/store/useAppStore";

export default function RegisterPage() {
  const { user, logout } = useAppStore();

  return (
    <Card className="max-w-md mx-auto space-y-4 text-center">
      <CheckCircle2 className="h-8 w-8 text-sky-600 dark:text-sky-400 mx-auto" />
      <div>
        <h1 className="text-lg font-bold">Already Signed In</h1>
        <p className="text-xs text-muted-foreground mt-1">
          You are currently signed in as <strong>{user?.email}</strong>.
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-2 justify-center">
        <Link href="/">
          <Button size="sm" className="w-full sm:w-auto">Go to Dashboard</Button>
        </Link>
        <Button size="sm" variant="secondary" onClick={logout}>
          Sign Out to Register Another Account
        </Button>
      </div>
    </Card>
  );
}
