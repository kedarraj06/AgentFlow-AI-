# Design System — AgentFlow AI

AgentFlow AI uses a **dark-first, developer-focused SaaS visual language** inspired by the clarity and precision of modern engineering tools (Linear, Vercel, GitHub, n8n, LangSmith) without copying proprietary layouts or assets.

---

## 1. Design Philosophy

- **Clarity Over Decoration:** Crisp surfaces, hairline borders, high signal-to-noise ratio, and data-first layouts.
- **No Visual Clutter:** Avoid gratuitous gradients, heavy drop shadows, neon glows, oversized border radii, or distracting animations.
- **Semantic Tokens Only:** All UI code must reference CSS custom properties / Tailwind semantic tokens (`bg-background`, `bg-surface`, `text-foreground`, `border-border`, `text-primary`). Never hardcode raw hex values in pages or components.

---

## 2. Color Palette & Semantic Tokens

### 2.1 Dark Theme (Default)

| Semantic Token | CSS Variable | Hex Value | Usage |
| :--- | :--- | :--- | :--- |
| Main Background | `--bg-main` | `#09090B` | App canvas, root viewport |
| Sidebar Background | `--bg-sidebar` | `#0C0C10` | Left navigation rail |
| Surface Background | `--bg-surface` | `#111116` | Cards, panels, tables |
| Elevated Surface | `--bg-elevated` | `#18181F` | Popovers, dropdowns, modals, code blocks |
| Hover Surface | `--bg-hover` | `#202028` | Row/button hover states |
| Primary Accent | `--accent-primary` | `#8B5CF6` | Primary CTAs, active indicators |
| Primary Hover | `--accent-primary-hover` | `#7C3AED` | Primary button hover |
| Secondary Accent | `--accent-secondary` | `#6366F1` | Graph edges, secondary highlights |
| Primary Text | `--text-primary` | `#FAFAFA` | Headings, primary labels, values |
| Secondary Text | `--text-secondary` | `#A1A1AA` | Subtitles, descriptions, table headers |
| Muted Text | `--text-muted` | `#71717A` | Timestamps, placeholders, non-critical captions |
| Border | `--border-default` | `#27272F` | 1px dividers, card/input borders |
| Success | `--status-success` | `#22C55E` | Completed, active, healthy |
| Warning | `--status-warning` | `#F59E0B` | Waiting for approval, retrying, budget warning |
| Error / Destructive | `--status-error` | `#EF4444` | Failed, rejected, destructive action |
| Information | `--status-info` | `#3B82F6` | Running, queued, informational callout |

### 2.2 Light Theme

| Semantic Token | CSS Variable | Hex Value | Usage |
| :--- | :--- | :--- | :--- |
| Main Background | `--bg-main` | `#F8FAFC` | App canvas |
| Surface Background | `--bg-surface` | `#FFFFFF` | Cards, panels, sidebar |
| Elevated Surface | `--bg-elevated` | `#F1F5F9` | Modals, code blocks, hover fills |
| Primary Accent | `--accent-primary` | `#7C3AED` | Primary CTAs, active indicators |
| Primary Text | `--text-primary` | `#0F172A` | Headings, primary content |
| Secondary Text | `--text-secondary` | `#475569` | Descriptions, metadata |
| Muted Text | `--text-muted` | `#64748B` | Captions, placeholders |
| Border | `--border-default` | `#E2E8F0` | Dividers, borders |
| Success | `--status-success` | `#15803D` | Completed, healthy |
| Warning | `--status-warning` | `#B45309` | Waiting for approval, warning |
| Error | `--status-error` | `#DC2626` | Failed, destructive |
| Information | `--status-info` | `#2563EB` | Running, informational |
| Chart Palette (`--chart-1`..`--chart-6`) | `--chart-1`..`--chart-6` | `#8B5CF6`, `#6366F1`, `#3B82F6`, `#22C55E`, `#F59E0B`, `#EC4899` (dark) / tuned accessible light counterparts | Recharts report & analytics visualizations |

### 2.3 Contrast & Accessibility Verification Rule
- Target **WCAG 2.2 AA** (`>= 4.5:1` for normal text, `>= 3:1` for large text and UI components).
- **Important Token Guardrail:** In dark mode, `#71717A` on `#09090B` / `#111116` sits near ~4.0–4.3:1. Use `--text-secondary` (`#A1A1AA`, ~7.8:1) for all essential readable metadata, form labels, and table captions; restrict `--text-muted` (`#71717A`) to decorative dividers, disabled states, or large text, or adjust lightness when contrast checks require >= 4.5:1.
- Never use color alone to convey status—pair every status color with an explicit text label and icon.

---

## 3. Typography

- **Primary UI Font:** `Inter` (`next/font/google`, fallback `system-ui, sans-serif`)
- **Monospace Font:** `JetBrains Mono` (`next/font/google`, fallback `ui-monospace, monospace`) for execution IDs, JSON payloads, logs, token counts, and model identifiers.

| Role | Size | Line Height | Weight |
| :--- | :--- | :--- | :--- |
| Page Title (`h1`) | `28px–32px` (`1.75rem–2rem`) | `1.2` | `600` (SemiBold) |
| Section Heading (`h2`) | `20px–24px` (`1.25rem–1.5rem`) | `1.3` | `600` |
| Card Heading (`h3`) | `16px–18px` (`1rem–1.125rem`) | `1.4` | `600` |
| Body Text | `14px–16px` (`0.875rem–1rem`) | `1.5` | `400` |
| Secondary / Meta | `12px–14px` (`0.75rem–0.875rem`) | `1.4` | `400–500` |
| Monospace Logs / Code | `12px–13px` (`0.75rem–0.8125rem`) | `1.5` | `400–500` |

Use `tabular-nums` (`font-variant-numeric: tabular-nums`) for all costs, token counts, durations, and KPI metrics.

---

## 4. Spacing, Layout & Radii

### 4.1 4px Spacing Scale
Use only multiples of `4px`:
`4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`, `40px`, `48px`, `64px`.

- Page container padding: `24px` (desktop), `16px` (mobile)
- Card internal padding: `16px` or `20px`
- Grid gaps: `16px` or `24px`
- Section vertical rhythm: `24px` or `32px`

### 4.2 Border Radius Scale
- **Small (`6px`):** Buttons, inputs, badges, small toggles
- **Medium (`8px`):** Cards, dropdown menus, table containers, tool pills
- **Large (`12px`):** Dialogs, workflow graph nodes, drawer panels
- **Extra Large (`16px`):** Feature callouts or onboarding containers (used sparingly)

### 4.3 Iconography
- Standardize on **Lucide React** (`strokeWidth={1.75}`), sized `16px` (`w-4 h-4`) in buttons/menus, `20px` (`w-5 h-5`) in headers/nav, `24px` (`w-6 h-6`) in empty states.

---

## 5. Core Reusable Component Inventory

All components live under `frontend/src/components/` (`ui/`, `layout/`, `agents/`, `workflows/`, `dashboard/`):

- **Primitives (`ui/`):** `Button`, `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `Dialog`, `ConfirmationDialog`, `Card`, `Table`, `Tabs`, `Tooltip`, `StatusBadge`, `DropdownMenu`, `SearchField`, `Pagination`, `Skeleton`, `EmptyState`, `ErrorState`.
- **Layout (`layout/`):** `AppShell`, `SidebarNav`, `TopBar`, `PageHeader`, `ThemeToggle`, `UserMenu`, `ApprovalIndicator`.
- **Domain (`agents/`, `workflows/`, `dashboard/`, `responses/`):** `AgentCard`, `WorkflowCard`, `WorkflowNodeCard`, `MetricCard`, `ExecutionTimeline`, `LogViewer`, `ApprovalCard`, plus the global `responses/` rendering system (`RichResponseRenderer`, `ReportViewer`, `ReportHeader`, `ReportSection`, `MarkdownRenderer`, `CodeBlock`, `ReportTable`, `ReportChart`, `WorkflowDiagram`, `ExecutionDagGraph`, `KeyTakeawayCard`, `InsightCard`, `MetricCard`, `SourceCitationCard`, `ImageGallery`, `ReportExportMenu`).

Every interactive component must define default, hover, focus-visible (`2px` ring using `--accent-primary`), active, disabled, and loading states, and respect `prefers-reduced-motion`.
