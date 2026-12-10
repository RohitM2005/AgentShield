# AgentShield Frontend (`frontend/`)

React + TypeScript + Vite + Tailwind CSS v4 interface implementing the Hybrid Monochrome Console design system (`Obsidian`/`Carbon` sidebar & technical surfaces, `Ivory`/`White` workspace, self-hosted `@fontsource/*` typography).

## Local Development (Windows Command Prompt)
1. Copy `.env.example` to `.env`:
   ```bat
   copy .env.example .env
   ```
2. Install dependencies and start the dev server (`http://localhost:5173`):
   ```bat
   npm install
   npm run dev
   ```
3. Verify production build and linter:
   ```bat
   npm run build
   npm run lint
   ```

## Security & Phase 01 Boundaries
* JWT state is stored in memory only (no `localStorage`/`sessionStorage`).
* Never expose agent API keys in `VITE_*` variables or browser code.
* Phase 01 provides the public landing page, split-screen login interface (pending Phase 02 API integration), protected route guards, and reusable dashboard shell/components.
