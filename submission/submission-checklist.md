# AgentShield — Final Submission Checklist

> Use this step-by-step checklist across the final 48 hours before project submission and viva defense.

---

## 1. Documentation & Diagrams (`submission/`)
- [x] Verify all 16 authorized files exist cleanly inside `submission/` (index, report, 15-slide presentation outline, architecture doc, 4 SVGs, 10-min demo script, 3-min emergency demo, 30 viva Q&As, deployment plan, budget, testing evidence, limitations, checklist).
- [x] Visually verify all 4 SVG diagrams (`architecture.svg`, `governance-workflow.svg`, `deployment-architecture.svg`, `hardware-architecture.svg`) in headless Chrome (`overlaps: []`, `clipped: []`, XML valid).
- [x] Generate widescreen 16:9 presentation export (`submission/AgentShield-Presentation.pptx`) and paginated PDF report (`submission/AgentShield-Project-Report.pdf`) inside `submission/`.
- [ ] Fill remaining `[PENDING]` institutional placeholders on the report cover page (institution name, department, student/guide names, roll numbers, academic year, submission date) before printing or institutional upload.

## 2. Engineering & Verification Hygiene (Before Rehearsal)
- [x] Record verified **Codex Phase 48.1** regression results (`65/65` automated tests + `36/36` Chromium assertions reported separately, build with `515.94 kB` warning, lint, redirect protection) in `submission/testing-evidence.md`.
- [ ] Update `[PENDING]` placeholders in `submission/testing-evidence.md` once Codex completes **Phase 48.2** local MCP & security verification (never mark pending checks as passed).
- [ ] If live **ChatGPT Plus / Claude Free MCP** connectivity (mandatory OAuth, tunnel, tool invocation, Live voice) completes before submission, record verified evidence; otherwise keep marked *Pending / Unverified*.
- [ ] Confirm `backend/` status accurately in slides & verbal defense (reserved for Developer 2; unpublished progress unverified in checkout).
- [ ] Run clean local smoke check before demo day (`mock-server` startup, `frontend` build/dev load, `agent/scenario_demo.py list`).

## 3. Secret & Credential Safety Audit
- [ ] Confirm `.env` files (`frontend/.env`, `mock-server/.env`, `agent/.env`, `backend/.env`) and `.local/mock.sqlite` are **never** committed or displayed on screen.
- [ ] Clear browser `localStorage` and `sessionStorage` and verify zero JWTs persist across reloads.
- [ ] Ensure terminal font is clean (`14–16 pt`) and never run `type .env` or `cat .env` during live screen share or video capture.

## 4. Demonstration & Contingency Prep
- [ ] Rehearse **10-minute full demo** (`submission/demo-script.md`) using **Path A** (existing already-provisioned **`AgentShield Demo Agent`** — do not provision another privileged agent in the populated DB, and do not reset DBs).
- [ ] Rehearse **3-minute emergency demo** (`submission/emergency-demo.md`) with stopwatch.
- [ ] Record offline **1080p backup MP4 video** (`AgentShield-Backup-Demo-1080p.mp4`) and capture final live screenshots for the report/deck archive.
- [ ] Test HDMI/Type-C display adapter and offline playback at minimum 1280×720 / 1920×1080 resolution.

## 5. Viva & Hardware Readiness
- [ ] Review all 30 questions in `submission/viva-questions.md` (especially Fastify `5.12.8` vs Express, `riskScore: null`, atomic `EXECUTING`, external MCP OAuth vs `X-API-Key`, and offline air-gapped fire safety).
- [ ] If physical ESP32 hardware components are procured locally within ₹1,200–₹2,500, keep purchase notes separate from software expenditure (`₹0`); otherwise present `hardware-architecture.svg` explicitly as the target physical blueprint.
- [ ] Confirm `git status` is clean before tagging/packaging final submission archive (only when Developer 1 explicitly authorizes commit/push).
