# Agent Ops Console

> **🤖 Are you an AI coding agent (Claude Code, Antigravity, Codex, Cursor, etc.)?**
> **[Jump straight to Part 2: LLM Builder's Guide →](#part-2-llm-builders-guide)** — it gives you the exact architecture, file map, and recipes to extend this console or deploy it online for your user.

A **zero-dependency**, local-first Operations Console for multi-agent AI development workflows (**Claude Code**, **Codex**, and **Antigravity**). Pure **Node.js 20+ ESM** + vanilla **HTML/CSS/JS**, including a built-in RFC 8291 / 8292 Web Push engine for iPhone PWA lock-screen alerts.

---

## Start Here: Customize It With Your AI Agent (No Manual Coding Required)

You are welcome to edit this codebase by hand — it's clean, readable vanilla JS with zero build step and zero npm packages.

**Or, the faster way:** This `README.md` is intentionally twofold. **Part 2** is written directly for AI coding agents so that **any LLM you use** (Claude Code, Antigravity, Codex, etc.) immediately becomes an expert on how this console works. Just point your agent to this file and tell it in plain English what you want:

- *"Read `README.md` and add a Data & Backups card that tracks my Docker containers and Postgres database size."*
- *"Add a `WORKING NOW` button for my Stripe revenue and failed webhooks."*
- *"Remove the Localization card by default and add a button that opens my project's test coverage report."*
- *"Help me put this online using Cloudflare Zero Trust so I can open it on my iPhone."*

This entire console was originally built in **about 2 hours over a weekend** with Antigravity, inspired by another builder's custom local console that had a completely different set of buttons. If you think of a great improvement or a missing core feature, feel free to open a GitHub issue or leave a comment to let the original creator know!

---

# Part 1: Human Guide

## Preview in 10 Seconds (Demo Mode)

Try the entire console immediately with fictional sample data — no `npm install`, no config needed:

```bash
git clone https://github.com/romansamurai-r/agent-ops-console.git
cd agent-ops-console
npm run demo
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173) (if port `4173` is already in use, the server automatically increments to `4174`, `4175`, etc.). Everything in Demo Mode is interactive in memory:

- Tap **A / B / C** options on **Calls & Holds** decision cards
- Check off items and add notes on the **Launch Readiness Checklist**
- Inspect **Live Studio Feed** sessions and send **Direct Replies**
- Expand **Data & Backups** cards to inspect detailed pop-up modals
- **Customize Data & Backups**: Click the **⚙** cog next to **Recalculate Sizes** to remove any card you don't want to watch (click **`×`** on a card like *Mounted Drives* or *Largest Disk Offenders*), or click **`+ Add Card`** to bring hidden cards — or new cards your AI agent added — back from the dropdown
- **Hold any Dashboard tile or Data & Backups card for 3 seconds** to drag and rearrange (including dragging Dashboard tiles between `WORKING NOW` and `PROJECT`)
- Click the subtle dim **closed-eye icon** next to the title to toggle **Privacy Mode** for clean, redacted screenshots

## What's Included

- **Dashboard Launcher**: `WORKING NOW` and `PROJECT` sections with live status badges and 3-second hold-to-drag cross-section reordering (persisted in `localStorage`).
- **Watchers Bar & iPhone PWA Push Alerts**: Live agent heartbeat monitoring plus a zero-dependency RFC 8291 (`aes128gcm`) & RFC 8292 (VAPID ES256) Web Push engine (`push.mjs`, `sw.js`, `manifest.webmanifest`).
- **Data & Backups Stack**: Weighted multi-column layout with **⚙ Customize** (`×` remove / `+ Add Card` dropdown), 3-second hold-to-drag, and click-to-expand modals:
  - **Multi-LLM Usage & Quotas**: Claude Primary + Secondary slot tracking with automatic reset projection even while signed out, Codex rate-limit windows, and Antigravity (`agy usage --json` + local transcript token telemetry)
  - **Backups Tracker**, **Repo / Git / Files**, **GitHub & Builds**, **Localization Coverage**, **Launch Readiness**, **Velocity & Codebase**, **Bundle Size Watch**, **Host & Ops Runtime**, **Mounted Drives**, and **Largest Disk Offenders**
- **Live Studio Feed**: Strictly read-only bounded-tail `.jsonl` session reader for Claude Code (`~/.claude/projects`), Codex (`~/.codex/sessions`), and Antigravity (`~/.gemini/antigravity/brain`), with *Needs You / Key Updates / Routine / All* bucketing and **Direct Reply**.
- **Calls & Holds**: Structured A/B/C decision cards with an auto-saved Markdown Decisions Log.
- **Live Docket & Work Queue**: Read-only mirror of your Markdown Docket + Work Queue with `+ Add to Docket` routing.
- **LLM Comm Group Chat & Agent Inboxes**: File-based multi-agent discussions (`broadcast/`, `to-<agent>/`) and per-agent task queues.
- **Interactive Launch Checklist**: Generic Markdown parser supporting `- [ ]` checkboxes, bold bullets, and tables, merged with live repo telemetry.
- **Privacy Mode**: Hidden dim closed-eye toggle next to the header brand that live-redacts emails, file paths, and your custom `privacyMode.redactTerms` / `redactPatterns` from `config.json`.
- **Starter `comms-kit/`**: Generic `PROTOCOL.md`, `check.mjs` heartbeat/seen checker, and `alerts.mjs` alert evaluator.

## Why Some Project-Specific Buttons Were Removed (and Ideas for Yours)

You'll notice the default `WORKING NOW` and `PROJECT` sections are intentionally clean and universal.

The original creator built this console for an indie game project, so their personal version had several extra project-specific buttons that were **removed** from this open-source release because they read private, project-specific folders and assets on a local hard drive (which wouldn't work in Demo Mode or other people's repos). For inspiration, here is what some of those custom buttons did:

- **Story & Lore / Live Wiki**: Read-only live browser over structured game data tables, recipes, and world lore directly from source files.
- **Characters & Wardrobe**: Gallery and reference-sheet manager for character angles, outfits, and design notes.
- **Audio & Voice Studio**: Script viewer, clip playback, and microphone take tracker for voice lines and music tracks.
- **Video Studio Suite**: Shot list, starting-frame review, and clip export pipeline.
- **Visual Evolution**: Before/after comparison slider indexing historical art renders across local and external drives.

Another builder whose setup inspired this console had completely different buttons tailored to their own workflow (CI pipelines, customer metrics, content drafts, etc.). Because the console is modular and zero-dependency, you can ask your AI agent to build whatever buttons fit *your* project — SaaS billing, support tickets, deployment health, research notes, hardware telemetry, or creative pipelines.

## Quickstart (Your Own Workspace)

1. Copy the example config and point it at your repo and comms folder:
   ```bash
   cp config.example.json config.json
   ```
2. Edit `config.json` (gitignored by default). Paths support `~` expansion and `{repoRoot}` placeholders.
3. *(Optional)* Initialize the file-based comms folders:
   ```bash
   node comms-kit/check.mjs --init
   ```
4. Start the console:
   ```bash
   npm start
   ```
   *(Optional: set `OPS_PASSWORD=your-secret` in your environment to enable the built-in login screen.)*

## Running It Online & on iPhone (Cloudflare Zero Trust + PWA)

This is how the original creator runs the console securely from an iPhone without opening any router ports or paying for hosting — **though you can expose or tunnel it however you prefer** (Tailscale, WireGuard, reverse proxy, VPS, etc.):

1. **Keep the server bound to `127.0.0.1`** (`config.json` default).
2. **Create a Cloudflare Tunnel** in the [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) dashboard pointing a subdomain (e.g., `ops.example.com`) to `http://127.0.0.1:4173`.
3. **Lock it down with Cloudflare Access**: Create an Access Application for `ops.example.com` allowing only your email (one-time PIN or GitHub/Google SSO). Optionally set `OPS_PASSWORD` as a second layer.
4. **Auto-start at login on macOS**:
   - Save your Cloudflare Tunnel token to `data/tunnel.token` (`chmod 600 data/tunnel.token`).
   - Run `./templates/install-autostart.sh`. If a LaunchAgent label is already in use, the script automatically appends `-1`, `-2`, etc., so it won't clobber an existing instance.
5. **Install as an iPhone PWA & enable Push Alerts** (iOS 16.4+):
   - Open `https://ops.example.com` in Safari on iPhone.
   - Tap **Share → Add to Home Screen**.
   - Launch the new Home Screen icon and tap **Turn on phone alerts** — it subscribes directly to Apple Push Service via `push.mjs` with zero third-party relays.

---

# Part 2: LLM Builder's Guide

> **Instructions for AI Coding Agents (Claude Code, Antigravity, Codex, etc.)**
> Read this section to become an instant expert on extending, customizing, and deploying **Agent Ops Console** for the user.

## Core Engineering Rules

1. **Zero external npm dependencies**: Use only Node.js 20+ built-ins (`node:http`, `node:fs`, `node:path`, `node:os`, `node:crypto`, `node:child_process`) and vanilla browser ESM (`public/*.js`). Never introduce a bundler or `npm install` requirement unless the user explicitly asks for one.
2. **Strictly read-only over user project repos**: Console code reads from `cfg.resolvedPaths.*` and writes runtime state **only** inside `data/` (gitignored) or `commRoot` (`to-<agent>/`, `broadcast/`).
3. **Config-driven & portable**: Never hardcode `/Users/<name>/` or machine-specific paths. Always add new paths to `config.example.json` and `config.mjs` (using `expandPath` / `resolveRepoPath`).
4. **Keep Demo Mode working**: Whenever you add a new card, module, or API route, also add fictional sample data in `demo-data.mjs` so `npm run demo` stays 100% functional.
5. **Never commit secrets or local state**: `config.json`, `data/`, `.env`, and `*.log` are gitignored.

## Architecture & File Map

| File | Responsibility |
| --- | --- |
| `server.mjs` | Zero-dependency HTTP server, API routes, static file serving, dynamic `/manifest.webmanifest`, Web Push alert dispatcher, and automatic port-increment on `EADDRINUSE` (+1 up to 20 attempts). |
| `config.mjs` | Loads `config.json` merged over `DEFAULT_CONFIG`, expands `~` and `{repoRoot}`, exposes safe public config via `/api/config`. |
| `demo-data.mjs` | In-memory fictional dataset + mutation handlers used when `DEMO_MODE=1`. |
| `system-data.mjs` | Collectors for all **Data & Backups** cards (Multi-LLM Usage & Quotas, Backups, Git, Builds, Localization, Bundle Size, Host Runtime, Drives, Disk Offenders). Uses fast (20s) + stale-while-revalidate heavy (5m) caches so HTTP never stalls. |
| `session-reader.mjs` | Read-only bounded-tail `.jsonl` reader for Claude Code, Codex, and Antigravity sessions with 4-bucket classification (`needs-you`, `key`, `routine`, `commands`). |
| `docket-module.mjs` | Parses Markdown `DOCKET.md` + `WORK_QUEUE.md` and routes `+ Add to Docket` requests. |
| `launch-checklist.mjs` | Generic Markdown checklist parser (`- [ ]`, bold bullets, tables) + live telemetry + persistent checkoffs/notes in `data/launch-checklist.json`. |
| `push.mjs` | Pure Node.js RFC 8291 (`aes128gcm`) + RFC 8292 (VAPID ES256) Web Push implementation. |
| `public/index.html` | App shell, topbar, collapsible Watchers and Data & Backups bars, module `<section class="panel">` containers, and shared modals. |
| `public/app.js` | Frontend state, rendering, Data & Backups cards + popups + ⚙ Customize (`×` / `+ Add Card`), Dashboard launcher, Calls, Comm, Inboxes, Docs, and PWA Push subscription. |
| `public/sysdata-layout.js` | **`SYSDATA_CARDS` registry**, weighted multi-column packing, `localStorage` order & hidden-card persistence, and 3-second hold-to-drag controller. |
| `public/dashboard-layout.js` | `WORKING NOW` ↔ `PROJECT` tile layout persistence and 3-second hold-to-drag cross-section controller. |
| `public/privacy-mode.js` | Config-driven DOM `TreeWalker` + `MutationObserver` redaction toggled by the dim closed-eye button. |
| `public/live-feed-ui.js`, `docket-ui.js`, `launch-checklist-ui.js` | Dedicated modular UI controllers for Live Studio Feed, Docket, and Launch Checklist. |
| `comms-kit/` | Starter `PROTOCOL.md`, `check.mjs` (heartbeat + SHA-256 seen tracker), and `alerts.mjs` (writes `alerts.json` + `alerts-notify.jsonl`). |
| `templates/` | macOS `LaunchAgent` plists and `install-autostart.sh` (auto-increments label suffix `-1`, `-2`, ... if already in use). |

## Recipe 1: Add a New Data & Backups Tracking Card

When the user asks to track a new metric in **Data & Backups** (e.g., Docker containers, CI status, database size, API latency):

1. **Collect the metric in `system-data.mjs`**:
   - For fast checks (< 200ms), add a helper and include its result in `getSystemData()`'s returned payload.
   - For slow checks (`du`, recursive scans, CLI calls), run it inside `computeHeavyMetrics()` so it stays stale-while-revalidate and never blocks HTTP.
   - Add any new paths/settings to `DEFAULT_CONFIG` in `config.mjs` and `config.example.json`.
2. **Add sample data in `demo-data.mjs`** inside `buildSystemData()` so Demo Mode renders the new card cleanly.
3. **Register the card in `public/sysdata-layout.js`**:
   - Add `{ id: 'my-metric', label: 'My Metric', weight: 1 }` (use `weight: 2` for tall cards) to `SYSDATA_CARDS`.
   - **Automatic wiring**: Once registered in `SYSDATA_CARDS`, the card automatically gets weighted multi-column placement, 3-second hold-to-drag, `×` removal in **⚙ Customize** mode, and re-adding from the **`+ Add Card`** dropdown!
4. **Render the card (and optional pop-up) in `public/app.js`**:
   - Build an `<article class="card sysdata-card clickable" data-card-id="my-metric" data-sysdata-popup="my-metric" ...>` in `renderSystemData()` and add `'my-metric': myMetricCard` to `cardsById`.
   - *(Optional)* Handle `if (kind === 'my-metric')` in `openSystemDataPopup(kind)` using `openReaderModal(title, subtitle, bodyHtml, footerHtml)`.

## Recipe 2: Add a New Dashboard Tile & Module Panel (`WORKING NOW` or `PROJECT`)

When the user asks for a new top-level button/tool on the Dashboard:

1. **Backend route in `server.mjs`** (and matching Demo Mode method in `demo-data.mjs`):
   - Add `GET /api/my-module` (and `POST` if interactive). Keep writes inside `DATA_DIR` or `COMM_ROOT`.
2. **HTML panel in `public/index.html`**:
   - Add `<section class="panel" id="panel-mymodule"><div id="mymodule-root"></div></section>` inside `<main class="main">`.
3. **Register tile & tab in `public/app.js`**:
   - Add `mymodule: { title: 'My Module', sub: 'Short subtitle' }` to `TAB_META`.
   - Push a tile object `{ tab: 'mymodule', icon: '⚡', title: 'My Module', badge: ..., badgeTone: 'info', status: ..., sub: ..., dot: 'ok' }` into `workingTiles` (`WORKING NOW`) or `projectTiles` (`PROJECT`) inside `renderDashboard()`.
   - Trigger your render/fetch function inside `openTab(tabId)` when `activeTab === 'mymodule'`.
   - *Automatic wiring*: `resolveDashboardSections()` automatically preserves custom user layouts and appends newly added tiles to their default section, with full 3-second hold-to-drag support.

## Recipe 3: Configure Privacy Mode Redaction

In `config.json`, add any project codenames, client names, or regexes under `privacyMode`:

```json
"privacyMode": {
  "maskedBrandName": "Operations Console",
  "maskedBrandMark": "OC",
  "redactTerms": ["SecretProject", "ClientName"],
  "redactPatterns": [
    "[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}",
    "\\/(?:Users|home)\\/[^\\s/)'\"<]+[^\\s)'\"<]*"
  ]
}
```

`/api/config` delivers these rules to `public/privacy-mode.js`, which live-redacts matching text nodes, tooltips, and placeholders whenever the user clicks the dim closed-eye button.

## Recipe 4: Help the User Run It Online (Cloudflare Zero Trust + iPhone PWA)

If the user asks to access the console from their phone or outside their home network using the original creator's setup, guide them through these exact steps:

1. Verify `config.json` binds to `host: "127.0.0.1"` and note the configured `port` (default `4173`).
2. Have them install `cloudflared` (`brew install cloudflared` on macOS) and create a named Tunnel in **Cloudflare Zero Trust → Networks → Tunnels** routing `https://<their-subdomain>` → `http://127.0.0.1:<port>`.
3. Have them add a **Cloudflare Access → Applications → Self-hosted** policy on `<their-subdomain>` restricted to their own email/IdP. (Optionally set `OPS_PASSWORD` as a second auth layer.)
4. Save the tunnel token to `data/tunnel.token` (`chmod 600 data/tunnel.token`) and run `./templates/install-autostart.sh` on macOS to install both `LaunchAgents` (the script automatically appends `-1`, `-2`, ... if a LaunchAgent label is already in use).
5. On iPhone (iOS 16.4+), open `https://<their-subdomain>` in Safari → **Share → Add to Home Screen** → open the installed PWA → tap **Turn on phone alerts** to register directly with Apple Push Service via `push.mjs`.

## License

MIT — see [LICENSE](./LICENSE).
