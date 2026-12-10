# Design System — AgentShield Hybrid Monochrome Console

* **Status:** **APPROVED** (10 December 2026) — replaces the provisional dark slate and teal placeholder tokens.
* **Visual Reference:** User-supplied reference screenshot (adapted from `https://pin.it/6aSY3fJhC`, provided in Antigravity chat; note that `docs/references/frontend-reference.webp` is not currently saved inside the repository). All runtime visuals are original inline SVG and CSS elements with zero runtime dependency on Pinterest.
* **Surface Mode (MVP):** **Hybrid Contrast Console** (no additional dark-mode toggle during MVP):
  * **Public Landing Hero & Login Left Pane:** `Obsidian` (`#080808`) with upper silver-mist atmospheric gradient, inline-SVG metallic sphere, and flowing parallel contour waves, transitioning crisply into `Ivory` (`#F2F2EF`) and `White` (`#FFFFFF`).
  * **Dashboard Collapsible Sidebar (`240px` expanded / `68px` collapsed):** `Obsidian` (`#080808`) and `Carbon` (`#171717`) with `Graphite` (`#303030`) `1px` borders.
  * **Dashboard Main Content Canvas:** `Ivory` (`#F2F2EF`) canvas, `White` (`#FFFFFF`) cards/tables, and `Mist` (`#D9D9D6`) `1px` dividers.
  * **Technical JSON & Terminal Blocks:** `Carbon` (`#171717`) surface, `Graphite` (`#303030`) border, and `White` (`#FFFFFF`) / `Silver` (`#B8B8B8`) monospace text.

## 1. Color Tokens

### Monochrome Palette
* `Obsidian`: `#080808` (hero dark canvas, sidebar base, primary light-mode solid CTA)
* `Carbon`: `#171717` (elevated dark cards, sidebar active/hover surfaces, JSON/terminal blocks)
* `Graphite`: `#303030` (dark borders, dark-mode dividers, subtle secondary dark surfaces)
* `Steel`: `#737373` (muted metadata/captions on dark surfaces and large headers; use `#525252` or `Graphite` `#303030` for small body text on `Ivory`/`White` to guarantee WCAG AA `>= 4.5:1` contrast)
* `Silver`: `#B8B8B8` (muted body text and subtle iconography on `Obsidian`/`Carbon`)
* `Mist`: `#D9D9D6` (light-mode borders, table dividers, structural hairlines)
* `Ivory`: `#F2F2EF` (main dashboard canvas, alternating light landing sections)
* `White`: `#FFFFFF` (primary light cards, tables, modals, dark-mode primary headings/text)

### Semantic Security Indicators (Functional Only)
Reserve semantic colors strictly for security decisions, request/agent states, and validation feedback—never as decorative accents, and always paired with explicit text labels/icons:
* **Success / `ALLOW` / `ALLOWED` / `ACTIVE` / `EXECUTED`:** `#22C55E`
* **Block / Error / `BLOCK` / `BLOCKED` / `REJECTED` / `FAILED`:** `#EF4444`
* **Approval / Warning / `HUMAN_APPROVAL` / `PENDING` / `EXPIRED`:** `#EAB308`

## 2. Typography (Self-Hosted Fontsource)
Use self-hosted `@fontsource/*` packages (required weights only; no Google Fonts CDN links):
* **Display, Headings & Brand (`--font-display`):** `Space Grotesk` (`500`, `600`, `700`), fallback `'Inter', system-ui, -apple-system, sans-serif`.
* **Body & Interface Controls (`--font-sans`):** `Inter` (`400`, `500`, `600`), fallback `system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif` (use `tabular-nums` for metrics, risk scores, timestamps, and table totals).
* **Technical JSON, IDs & Terminal Output (`--font-mono`):** `JetBrains Mono` (`400`, `500`), fallback `'Cascadia Code', Consolas, monospace`.

## 3. Spacing, Radii & Elevation
* **Spacing Scale:** `4px` base unit (`4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, `64px`, `96px`).
* **Radii:** `8px` for inputs, dashboard buttons, badges, and JSON/terminal panels; `10px–12px` for cards, data containers, and modals; `9999px` (pill) for hero outlined CTAs and compact status pills.
* **Borders & Elevation:** Crisp `1px` borders (`Graphite #303030` on dark, `Mist #D9D9D6` on light) with restrained shadows; avoid excessive glassmorphism or decorative gradients.

## 4. Page & Shell Structure
* **Public Landing (`/`):** Minimal single-row nav (`AgentShield` geometric mark, section anchors, `Launch Console` pill CTA) -> `Obsidian` hero (*"Intelligence. Under control."*, metallic sphere + contour wave SVGs, outlined pill CTAs) -> dark-to-light split (`Ivory`/`White` security pillars with dual-dot motif + embedded `Carbon` governance preview card) -> system architecture & 6-action flow -> human approval workflow -> final CTA & honest-scope footer.
* **Authentication (`/login`):** Responsive 50/50 split-screen (`Obsidian` abstract sphere/wave artwork on left; `White`/`Ivory` `POST /api/auth/login` form on right with email, password visibility toggle, validation, loading state, and `401` error handling; no unsupported registration or password reset links).
* **Dashboard Shell (Protected):** Collapsible `Obsidian`/`Carbon` sidebar, responsive mobile drawer, top navigation bar (breadcrumbs/page title, explicit `MOCK MODE — Simulated` vs `LIVE BACKEND` environment indicator, user email & role badge, logout), reusable `PageHeader`, and role-gated navigation (`ADMIN`: Overview, Agents, Requests, Approval Center, Audit Logs, Policies [read-only], Agent Playground; `APPROVER`: Approval Center).

## 5. Reusable Components & Motion
* **Components:** Metric cards, filterable data tables, search/filter bars, decision/status badges, lifecycle steppers (`PENDING -> APPROVED/REJECTED/EXPIRED -> EXECUTING -> EXECUTED/FAILED`), SVG risk distribution charts, modals & confirmation dialogs (mandatory comment on Approve/Reject), one-time `ADMIN` agent-registration `apiKey` dialog (with clipboard warning and memory wipe on close/navigation/logout per `SECURITY.md`), `Carbon` JSON viewers, skeletons, empty/error states, and toasts.
* **Agent Playground:** Developer-console layout; interactive synthetic scenarios (`ALLOW`, `BLOCK`, `HUMAN_APPROVAL`) in `mock` mode; read-only/disabled with Python terminal instructions in `live` MVP mode; never stores or exposes agent keys in React.
* **Animations (CSS & SVG Only):** Gentle metallic sphere float, subtle SVG wave contour drift, staggered hero reveal, IntersectionObserver section transitions, `150ms–200ms` hover states, smooth SVG chart transitions, terminal-line response reveal, and loading skeletons. All non-essential motion disabled under `@media (prefers-reduced-motion: reduce)`. No Three.js or GSAP.
* **Accessibility:** WCAG AA text contrast, semantic colors never used alone without text/icons, keyboard navigation, visible focus rings, modal focus traps, and `aria-live` status regions.
