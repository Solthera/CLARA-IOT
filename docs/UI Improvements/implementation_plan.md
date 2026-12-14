# CLARA-IOT — Clean Minimalist SaaS UI Redesign & `src/` Restructure Plan

## Goal Description

Redesign the entire **CLARA-IOT** web interface into a **Clean Minimalist SaaS** aesthetic (inspired by Shadcn UI, Stripe, and Raycast) and restructure the flat [src/](../../src) directory into a clean, modular frontend architecture (`styles/`, `lib/`, `components/`, `pages/`), while keeping **100% of backend logic, API contracts, database queries, MQTT flows, and safety invariants untouched**.

Key transformations:
1. **Modular `src/` Restructure:** Break up the 1,907-line `src/main.tsx` monolith, eliminate circular-import workarounds (e.g., `IrLanes` receiving `HistoryPage` as a prop), remove dead legacy components (`Overview`, `SensorRow`), and organize 1 page = 1 file under `src/pages/`.
2. **Three-Layer Design Token System (`design-system` + `ui-ux-pro-max` skills):** Consolidate ~101 KB of 9 overlapping CSS files into 4 clean stylesheets (`tokens.css`, `primitives.css`, `shell.css`, `pages.css`) with Primitive → Semantic → Component CSS variables supporting **Dark Mode**, **Light Mode** (≥ 4.5:1 contrast), `prefers-reduced-motion`, and **A4 Print / Save as PDF** (`@media print`).
3. **Unified Global Sidebar (`AppShell`):** Replace the per-module sidebar + *"Switch application"* dropdown with a single grouped global sidebar across all 16 routes (including `/dashboard` and newly surfacing `/monitoring/ir`).
4. **100% English UI Standardization:** Standardize all remaining Indonesian UI text into clear, concise English while keeping wire/database payloads (`Merah`, `Biru`, `Kuning`, etc.) 100% compatible with the backend and firmware.
5. **Playwright UI Suite Update:** Update [tests/browser/workspace.spec.ts](../../tests/browser/workspace.spec.ts), [tests/browser/refinements.spec.ts](../../tests/browser/refinements.spec.ts), and [playwright.config.ts](../../playwright.config.ts) to verify all routes across Dark/Light themes and Desktop (`1440px`) / Mobile (`390px`) viewports.

---

## Non-Negotiable Constraints (Zero Backend / Flow Changes)

- No files under `server/`, `deploy/`, or `firmware/` are modified.
- All API routes, query params, HTTP methods, and wire payloads (`Merah`, `Biru`, `Kuning`, `Hijau`, `Hitam`, `Tidak dikenal`, `manual`, `gamepad`, `auto`, `simulator`, `device`, `import`, XLSX sheet `Pengukuran`) stay identical.
- Critical safety & academic rules from [docs/KETENTUAN.md](../KETENTUAN.md) and [docs/RENCANA-PERBAIKAN-WEB.md](../RENCANA-PERBAIKAN-WEB.md) remain intact:
  - `Stop robot` is never locked by in-flight commands (`stopLocked = busy || !data.online || user.role !== 'admin'`).
  - `CommandLifecycle` 30s countdown + `Queued → Sent → Confirmed` + `MQTT/HTTP` transport badge preserved.
  - Honest hardware/simulation/import labels, sensor freshness timestamps, command-angle disclaimers, PS4 local-preview disclaimer, and 2-step IR reset confirmation preserved.
  - `/reports` produces clean A4 PDF output via `@media print`.

---

## Target `src/` Directory Structure

```text
src/
├── main.tsx                       # Entry point (~15 lines: createRoot + BrowserRouter + App)
├── App.tsx                        # Session auth (/me), 2s dashboard polling, toast, <Routes>
├── styles/
│   ├── tokens.css                 # Three-layer tokens (Primitive -> Semantic -> Component), Dark/Light/Print, reset
│   ├── primitives.css             # Buttons, inputs, selects, segmented controls, badges, panels, tables, alerts, toasts
│   ├── shell.css                  # Unified AppShell (256px global sidebar, sticky topbar, mobile drawer, source bar)
│   └── pages.css                  # Page layouts (Login, Workspace bento, Operations/Control/Map/Pad, Sensors/IR/Color, RFID, Print)
├── lib/
│   ├── api.ts                     # HTTP fetch wrapper (/api/*) & formatters
│   ├── types.ts                   # Shared TypeScript models
│   ├── words.ts                   # Display translators for backend wire values
│   ├── navigation.ts              # Unified global sidebar groups & route metadata
│   └── use-now.ts                 # 1s clock hook for command countdowns
├── components/
│   ├── AppShell.tsx               # Unified Global Sidebar + Sticky Topbar + SourceNotice
│   ├── ui.tsx                     # PageHeading, Panel, MetricCard, Badge, Filters, Empty, Loading
│   ├── Chart.tsx                  # Recharts AreaChart wrapper
│   ├── CommandLifecycle.tsx       # 30s command progress stepper & StageBadge
│   ├── CommandTable.tsx           # Reusable command history table
│   ├── Disclosure.tsx             # Accessible collapsible <details>
│   ├── NetworkDiagram.tsx         # ESP1 <-> ESP-NOW <-> ESP2 architecture visual
│   ├── RobotDiagram.tsx           # Robotic arm SVG illustration
│   └── ThemeToggle.tsx            # Dark/Light theme switcher
└── pages/
    ├── LoginPage.tsx              # / (unauthenticated)
    ├── WorkspacePage.tsx          # /dashboard
    ├── OperationsPage.tsx         # /operations
    ├── RobotControlsPage.tsx      # /control
    ├── DiagnosticsPage.tsx        # /diagnostics
    ├── SensorsOverviewPage.tsx    # /monitoring
    ├── ColorMonitorPage.tsx       # /monitoring/color
    ├── IrLanesPage.tsx            # /monitoring/ir
    ├── SensorDetailPage.tsx       # /monitoring/gripper & /monitoring/power
    ├── HistoryPage.tsx            # /history (standalone & embedded)
    ├── CyclesPage.tsx             # /cycles
    ├── DataPage.tsx               # /data
    ├── ReportsPage.tsx            # /reports
    ├── SettingsPage.tsx           # /settings
    ├── RfidPage.tsx               # /rfid
    ├── NotificationsPage.tsx      # /notifications
    └── AccountPage.tsx            # /account
```

---

## Verification Plan

1. **TypeScript & Vite Build:** `npm run build` (`tsc -b && vite build`) — zero errors.
2. **Backend & Unit Tests:** `npm test` — zero regressions.
3. **Playwright E2E & Responsive Matrix:** `npx playwright test` against `http://127.0.0.1:3001` — verifying admin/viewer flows, dark/light themes, zero horizontal overflow across all routes on `390px` mobile and `1440px` desktop, and A4 PDF report generation.
