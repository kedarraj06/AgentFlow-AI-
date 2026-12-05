"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Bot,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Settings,
  ShieldCheck,
  Sun,
  Wrench,
  X,
} from "lucide-react";
import { useAuth, useTheme } from "@/components/providers";
import { Button, Skeleton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { api } from "@/services/endpoints";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", Icon: LayoutDashboard },
  { href: "/workflows", label: "Workflows", Icon: GitBranch },
  { href: "/agents", label: "Agents", Icon: Bot },
  { href: "/executions", label: "Executions", Icon: Activity },
  { href: "/approvals", label: "Approvals", Icon: CheckSquare, badgeKey: "approvals" as const },
  { href: "/tools", label: "Tools", Icon: Wrench },
  { href: "/analytics", label: "Analytics", Icon: BarChart3 },
  { href: "/settings", label: "Settings", Icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
    }
  }, [authLoading, user, pathname, router]);

  const { data: overview } = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: api.getAnalyticsOverview,
    enabled: Boolean(user),
    refetchInterval: 15_000,
  });

  if (authLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="w-full max-w-md space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    );
  }

  const pendingApprovals = overview?.waiting_approvals ?? 0;

  const renderNavLinks = (isMobile = false) => (
    <nav className="flex-1 space-y-1 px-2 py-4" aria-label="Main navigation">
      {NAV_ITEMS.map(({ href, label, Icon, badgeKey }) => {
        const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
        const showBadge = badgeKey === "approvals" && pendingApprovals > 0;
        return (
          <Link
            key={href}
            href={href}
            onClick={() => isMobile && setMobileOpen(false)}
            className={cn(
              "flex items-center gap-3 rounded-sm px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              active
                ? "bg-primary/15 text-foreground border border-primary/30"
                : "text-secondary hover:bg-hover hover:text-foreground border border-transparent"
            )}
          >
            <Icon className={cn("h-4 w-4 shrink-0", active && "text-primary")} aria-hidden="true" />
            {(!collapsed || isMobile) && <span className="flex-1 truncate">{label}</span>}
            {(!collapsed || isMobile) && showBadge && (
              <span className="rounded-sm bg-warning/20 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-warning">
                {pendingApprovals}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden md:flex md:flex-col border-r border-border bg-sidebar transition-all",
          collapsed ? "w-16" : "w-60"
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-border px-3">
          <Link href="/dashboard" className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground font-mono text-sm font-bold">
              AF
            </div>
            {!collapsed && (
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                AgentFlow AI
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="rounded-sm p-1 text-secondary hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderNavLinks(false)}

        <div className="border-t border-border p-3">
          <Link
            href="/settings/security"
            className="flex items-center gap-2.5 rounded-sm px-2 py-1.5 text-xs text-secondary hover:bg-hover hover:text-foreground"
          >
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span className="truncate">Security & Profile</span>}
          </Link>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-border bg-sidebar">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <span className="text-sm font-semibold text-foreground">AgentFlow AI</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-sm p-1 text-secondary hover:bg-hover hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(true)}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-sm p-1.5 text-secondary hover:bg-hover hover:text-foreground md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="hidden text-xs font-mono uppercase tracking-wider text-secondary sm:inline">
              Multi-Agent Orchestration
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link href="/workflows/new">
              <Button size="sm">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">New Workflow</span>
              </Button>
            </Link>

            {pendingApprovals > 0 && (
              <Link
                href="/approvals"
                className="inline-flex items-center gap-1.5 rounded-sm border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning hover:bg-warning/20"
              >
                <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="tabular-nums">{pendingApprovals} Pending</span>
              </Link>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="rounded-sm border border-border bg-surface p-2 text-secondary hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="hidden items-center gap-2 border-l border-border pl-3 sm:flex">
              <span className="max-w-[160px] truncate text-xs text-secondary">{user.email}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await signOut();
                  router.push("/login");
                }}
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
