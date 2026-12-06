"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  CheckSquare,
  ChevronRight,
  FolderOpen,
  GitBranch,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { useAuth, useTheme } from "@/components/providers";
import { Skeleton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { api } from "@/services/endpoints";

interface NavItem {
  href: string;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  badgeKey?: "approvals";
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: "Workspace",
    items: [
      { href: "/dashboard", label: "Overview", Icon: LayoutDashboard },
      { href: "/assistant", label: "AI Assistant", Icon: Sparkles },
      { href: "/workflows", label: "Workflows", Icon: GitBranch },
      { href: "/templates", label: "Templates", Icon: LayoutTemplate },
    ],
  },
  {
    title: "Resources",
    items: [
      { href: "/agents", label: "AI Agents", Icon: Bot },
      { href: "/integrations", label: "Integrations", Icon: Plug },
      { href: "/tools", label: "Tools", Icon: Wrench },
    ],
  },
  {
    title: "Operations",
    items: [
      { href: "/leads", label: "Leads", Icon: Users },
      { href: "/executions", label: "Executions", Icon: Activity },
      { href: "/approvals", label: "Approvals", Icon: CheckSquare, badgeKey: "approvals" },
    ],
  },
  {
    title: "Insights",
    items: [
      { href: "/analytics", label: "Analytics", Icon: BarChart3 },
      { href: "/artifacts", label: "Artifacts", Icon: FolderOpen },
    ],
  },
  {
    title: "Administration",
    items: [
      { href: "/settings", label: "Settings", Icon: Settings },
      { href: "/settings/security", label: "Security & Profile", Icon: ShieldCheck },
    ],
  },
];

const ROUTE_TITLES: Record<string, { section: string; title: string }> = {
  "/dashboard": { section: "Workspace", title: "Overview" },
  "/assistant": { section: "Workspace", title: "AI Assistant" },
  "/workflows": { section: "Workspace", title: "Workflows" },
  "/templates": { section: "Workspace", title: "Templates" },
  "/agents": { section: "Resources", title: "AI Agents" },
  "/integrations": { section: "Resources", title: "Integrations" },
  "/tools": { section: "Resources", title: "Tools" },
  "/leads": { section: "Operations", title: "Leads" },
  "/executions": { section: "Operations", title: "Executions" },
  "/approvals": { section: "Operations", title: "Approvals" },
  "/artifacts": { section: "Insights", title: "Artifacts" },
  "/analytics": { section: "Insights", title: "Analytics" },
  "/settings": { section: "Administration", title: "Settings" },
  "/settings/security": { section: "Administration", title: "Security & Profile" },
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const isBuilderRoute = /^\/workflows\/[^/]+\/builder$/.test(pathname);
  const [sidebarPref, setSidebarPref] = useState<boolean>(false);
  const [builderManualExpand, setBuilderManualExpand] = useState<boolean | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("af-sidebar-collapsed");
      if (saved === "true") setSidebarPref(true);
    } catch {
      // ignore storage restrictions
    }
  }, []);

  useEffect(() => {
    setBuilderManualExpand(null);
    setFocusMode(false);
    setMobileOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onFocusToggle = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>).detail;
      if (typeof detail?.active === "boolean") {
        setFocusMode(detail.active);
      } else {
        setFocusMode((f) => !f);
      }
    };
    window.addEventListener("agentflow:focus-mode", onFocusToggle);
    return () => window.removeEventListener("agentflow:focus-mode", onFocusToggle);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
    }
  }, [authLoading, user, pathname, router]);

  const { data: overview } = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: api.getAnalyticsOverview,
    enabled: Boolean(user),
    refetchInterval: 20_000,
  });

  const collapsed = isBuilderRoute
    ? focusMode || (builderManualExpand === null ? true : !builderManualExpand)
    : sidebarPref;

  const toggleCollapsed = () => {
    if (isBuilderRoute) {
      setBuilderManualExpand((prev) => (prev === null ? true : !prev));
    } else {
      const next = !sidebarPref;
      setSidebarPref(next);
      try {
        window.localStorage.setItem("af-sidebar-collapsed", String(next));
      } catch {
        // ignore storage errors
      }
    }
  };

  const breadcrumb = useMemo(() => {
    if (isBuilderRoute) return { section: "Workflows", title: "Visual Studio" };
    const exact = ROUTE_TITLES[pathname];
    if (exact) return exact;
    const prefix = Object.keys(ROUTE_TITLES)
      .sort((a, b) => b.length - a.length)
      .find((k) => pathname.startsWith(`${k}/`));
    if (prefix) return ROUTE_TITLES[prefix];
    return { section: "Workspace", title: "AgentFlow AI" };
  }, [pathname, isBuilderRoute]);

  const userInitial = useMemo(() => {
    const raw = user?.email?.trim() || "U";
    return raw.charAt(0).toUpperCase();
  }, [user?.email]);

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

  const renderNavGroups = (isMobile = false) => {
    const isExpanded = isMobile || !collapsed;
    return (
      <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-4" aria-label="Main navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="space-y-0.5">
            {isExpanded && (
              <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                {group.title}
              </div>
            )}
            {group.items.map(({ href, label, Icon, badgeKey }) => {
              const active =
                href === "/settings"
                  ? pathname === "/settings"
                  : pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
              const showBadge = badgeKey === "approvals" && pendingApprovals > 0;
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => isMobile && setMobileOpen(false)}
                  title={!isExpanded ? label : undefined}
                  aria-label={label}
                  className={cn(
                    "relative flex items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    !isExpanded && "justify-center px-0",
                    active
                      ? "bg-primary/12 text-primary"
                      : "text-secondary hover:bg-hover hover:text-foreground"
                  )}
                >
                  <Icon
                    className={cn("h-4 w-4 shrink-0", active ? "text-primary" : "text-secondary")}
                    aria-hidden="true"
                  />
                  {isExpanded && <span className="flex-1 truncate">{label}</span>}
                  {isExpanded && showBadge && (
                    <span className="rounded-sm bg-warning/15 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-warning">
                      {pendingApprovals}
                    </span>
                  )}
                  {!isExpanded && showBadge && (
                    <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-warning" />
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    );
  };

  return (
    <div
      className={cn(
        "flex bg-background text-foreground",
        isBuilderRoute ? "h-[100dvh] overflow-hidden" : "min-h-screen"
      )}
    >
      {/* Desktop Sidebar */}
      {!focusMode && (
        <aside
          className={cn(
            "hidden md:flex md:flex-col shrink-0 border-r border-border bg-sidebar transition-[width] duration-200",
            collapsed ? "w-[60px]" : "w-[228px]"
          )}
        >
          <div
            className={cn(
              "flex h-14 items-center border-b border-border",
              collapsed ? "justify-center px-2" : "justify-between px-3.5"
            )}
          >
            <Link
              href="/dashboard"
              className="flex items-center gap-2.5 overflow-hidden"
              title="AgentFlow AI"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground font-mono text-xs font-bold">
                AF
              </div>
              {!collapsed && (
                <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                  AgentFlow AI
                </span>
              )}
            </Link>
            {!collapsed && (
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="rounded-sm p-1 text-secondary hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}
          </div>

          {renderNavGroups(false)}

          {collapsed && (
            <div className="flex justify-center border-t border-border py-2.5">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="rounded-sm p-1.5 text-secondary hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            </div>
          )}
        </aside>
      )}

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-border bg-sidebar">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-sm bg-primary text-primary-foreground font-mono text-xs font-bold">
                  AF
                </div>
                <span className="text-sm font-semibold text-foreground">AgentFlow AI</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-sm p-1 text-secondary hover:bg-hover hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavGroups(true)}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 min-h-0 flex-1 flex-col">
        {!focusMode && (
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-border bg-surface/95 px-4 backdrop-blur sm:px-5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-sm p-1.5 text-secondary hover:bg-hover hover:text-foreground md:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs min-w-0">
                <span className="hidden text-muted sm:inline">{breadcrumb.section}</span>
                <ChevronRight className="hidden h-3.5 w-3.5 text-muted sm:inline" aria-hidden="true" />
                <span className="truncate font-semibold text-foreground">{breadcrumb.title}</span>
              </nav>
            </div>

            <div className="flex items-center gap-2">
              <Link
                href="/approvals"
                title={pendingApprovals > 0 ? `${pendingApprovals} pending approvals` : "Approvals"}
                aria-label="Pending approvals"
                className={cn(
                  "relative inline-flex items-center gap-1.5 rounded-sm border px-2 py-1.5 text-xs font-medium transition-colors",
                  pendingApprovals > 0
                    ? "border-warning/40 bg-warning/10 text-warning hover:bg-warning/20"
                    : "border-border bg-surface text-secondary hover:bg-hover hover:text-foreground"
                )}
              >
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                {pendingApprovals > 0 && <span className="tabular-nums">{pendingApprovals}</span>}
              </Link>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
                title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
                className="rounded-sm border border-border bg-surface p-1.5 text-secondary hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              {/* Compact User Avatar Dropdown */}
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-label="Account menu"
                  aria-expanded={menuOpen}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-primary/15 text-xs font-semibold text-primary hover:bg-primary/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {userInitial}
                </button>

                {menuOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-md border border-border bg-surface p-1.5 shadow-lg z-50">
                    <div className="border-b border-border px-2.5 py-2">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                        Signed in
                      </p>
                      <p className="truncate text-xs font-medium text-foreground">{user.email}</p>
                    </div>
                    <div className="py-1">
                      <Link
                        href="/settings"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground hover:bg-hover"
                      >
                        <Settings className="h-3.5 w-3.5 text-secondary" />
                        Settings
                      </Link>
                      <Link
                        href="/settings/security"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs text-foreground hover:bg-hover"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-secondary" />
                        Security &amp; Profile
                      </Link>
                    </div>
                    <div className="border-t border-border pt-1">
                      <button
                        type="button"
                        onClick={async () => {
                          setMenuOpen(false);
                          await signOut();
                          router.push("/login");
                        }}
                        className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-xs text-destructive hover:bg-destructive/10"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>
        )}

        <main
          className={cn(
            isBuilderRoute
              ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
              : "mx-auto w-full max-w-7xl flex-1 p-5 sm:p-6"
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
