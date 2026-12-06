"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Clock,
  Code2,
  FileOutput,
  GitBranch,
  Plug,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  X,
  Zap,
} from "lucide-react";
import { Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import type { UniversalNodeSpec } from "@/types/api";
import { CATEGORY_META } from "./types";

const CATEGORY_ORDER = [
  "trigger",
  "ai_agent",
  "logic",
  "code",
  "integration",
  "approval",
  "output",
];

const RECOMMENDED_TYPES = [
  "trigger.google_form",
  "ai.agent",
  "logic.if_else",
  "integration.google_sheets",
  "integration.gmail",
  "hitl.approval",
];

function CategoryIcon({ category }: { category: string }) {
  switch (category) {
    case "trigger":
      return <Zap className="h-3.5 w-3.5" aria-hidden="true" />;
    case "ai_agent":
      return <Bot className="h-3.5 w-3.5" aria-hidden="true" />;
    case "logic":
      return <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />;
    case "code":
      return <Code2 className="h-3.5 w-3.5" aria-hidden="true" />;
    case "integration":
      return <Plug className="h-3.5 w-3.5" aria-hidden="true" />;
    case "approval":
      return <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />;
    default:
      return <FileOutput className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

export function NodeLibrarySidebar({
  open,
  catalog,
  onSelectNode,
  onClose,
}: {
  open: boolean;
  catalog: UniversalNodeSpec[];
  onSelectNode: (spec: UniversalNodeSpec) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [activeCat, setActiveCat] = useState<string>("all");
  const [recentTypes, setRecentTypes] = useState<string[]>([]);
  const [favoriteTypes, setFavoriteTypes] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      const r = JSON.parse(window.localStorage.getItem("af-recent-nodes") || "[]");
      const f = JSON.parse(window.localStorage.getItem("af-fav-nodes") || "[]");
      if (Array.isArray(r)) setRecentTypes(r);
      if (Array.isArray(f)) setFavoriteTypes(f);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => searchRef.current?.focus(), 60);
    }
  }, [open]);

  if (!open) return null;

  const toggleFav = (e: React.MouseEvent, nodeType: string) => {
    e.stopPropagation();
    setFavoriteTypes((prev) => {
      const next = prev.includes(nodeType)
        ? prev.filter((x) => x !== nodeType)
        : [nodeType, ...prev].slice(0, 12);
      try {
        window.localStorage.setItem("af-fav-nodes", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const pickSpec = (spec: UniversalNodeSpec) => {
    setRecentTypes((prev) => {
      const next = [spec.node_type, ...prev.filter((x) => x !== spec.node_type)].slice(0, 6);
      try {
        window.localStorage.setItem("af-recent-nodes", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    onSelectNode(spec);
  };

  const filtered = catalog.filter((n) => {
    if (activeCat === "favorites") return favoriteTypes.includes(n.node_type);
    if (activeCat !== "all" && n.category !== activeCat) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      n.name.toLowerCase().includes(q) ||
      n.node_type.toLowerCase().includes(q) ||
      n.description.toLowerCase().includes(q)
    );
  });

  const recentSpecs = recentTypes
    .map((t) => catalog.find((c) => c.node_type === t))
    .filter((x): x is UniversalNodeSpec => Boolean(x));

  const recommendedSpecs = RECOMMENDED_TYPES.map((t) =>
    catalog.find((c) => c.node_type === t)
  ).filter((x): x is UniversalNodeSpec => Boolean(x));

  const grouped = CATEGORY_ORDER.map((c) => ({
    category: c,
    meta: CATEGORY_META[c] ?? { label: c, iconBg: "bg-elevated", iconText: "text-foreground" },
    items: filtered.filter((spec) => spec.category === c),
  })).filter((g) => g.items.length > 0);

  return (
    <aside
      className="absolute left-3 top-14 z-30 flex max-h-[calc(100%-72px)] w-[300px] sm:w-[320px] flex-col rounded-lg border border-border bg-surface shadow-xl"
      aria-label="Node Picker"
    >
      <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <span className="text-xs font-semibold text-foreground">Add Node</span>
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-[11px] text-muted">Click or drag</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close node library"
            className="rounded-sm p-1 text-secondary hover:bg-hover hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="border-b border-border p-3 space-y-2.5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted"
            aria-hidden="true"
          />
          <Input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search triggers, apps, AI, logic..."
            className="h-8 pl-8 text-xs"
            aria-label="Search node library"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {[
            { key: "all", label: "All" },
            ...(favoriteTypes.length > 0 ? [{ key: "favorites", label: "★ Saved" }] : []),
            ...CATEGORY_ORDER.map((c) => ({ key: c, label: CATEGORY_META[c]?.label ?? c })),
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveCat(tab.key)}
              className={cn(
                "rounded-sm px-2 py-0.5 text-[11px] font-medium transition-colors",
                activeCat === tab.key
                  ? "bg-primary/15 text-primary"
                  : "bg-elevated/70 text-secondary hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        {!search.trim() && activeCat === "all" && recentSpecs.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 px-1.5 text-[11px] font-semibold text-muted">
              <Clock className="h-3 w-3" />
              <span>Recently Used</span>
            </div>
            <div className="flex flex-wrap gap-1 px-1">
              {recentSpecs.map((spec) => (
                <button
                  key={`rec-${spec.node_type}`}
                  type="button"
                  onClick={() => pickSpec(spec)}
                  className="rounded-sm border border-border bg-elevated px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/50"
                >
                  {spec.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {!search.trim() && activeCat === "all" && recommendedSpecs.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 px-1.5 text-[11px] font-semibold text-muted">
              <Sparkles className="h-3 w-3 text-primary" />
              <span>Recommended</span>
            </div>
            <div className="grid grid-cols-2 gap-1 px-1">
              {recommendedSpecs.map((spec) => (
                <button
                  key={`reco-${spec.node_type}`}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("application/agentflow-node", JSON.stringify(spec));
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onClick={() => pickSpec(spec)}
                  className="truncate rounded-sm border border-border bg-elevated/50 px-2 py-1.5 text-left text-[11px] font-medium text-foreground hover:border-primary/50 hover:bg-hover"
                >
                  {spec.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {grouped.map((group) => (
          <div key={group.category} className="space-y-1">
            <div className="px-1.5 text-[11px] font-semibold text-muted">
              {group.meta.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((spec) => {
                const isFav = favoriteTypes.includes(spec.node_type);
                return (
                  <div
                    key={spec.node_type}
                    role="button"
                    tabIndex={0}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("application/agentflow-node", JSON.stringify(spec));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onClick={() => pickSpec(spec)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pickSpec(spec);
                      }
                    }}
                    className="group flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <div
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-sm",
                        group.meta.iconBg,
                        group.meta.iconText
                      )}
                    >
                      <CategoryIcon category={spec.category} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-foreground">
                        {spec.name}
                      </div>
                      <p className="truncate text-[11px] text-muted">{spec.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => toggleFav(e, spec.node_type)}
                      aria-label={isFav ? `Remove ${spec.name} from saved` : `Save ${spec.name}`}
                      className={cn(
                        "rounded-xs p-1 opacity-0 transition-opacity group-hover:opacity-100",
                        isFav ? "opacity-100 text-warning" : "text-muted hover:text-foreground"
                      )}
                    >
                      <Star className={cn("h-3 w-3", isFav && "fill-current")} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {grouped.length === 0 && (
          <p className="py-8 text-center text-xs text-muted">No matching nodes found.</p>
        )}
      </div>
    </aside>
  );
}
