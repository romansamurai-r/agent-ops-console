# Agent Ops Console

> **Are you an LLM (Claude, Antigravity, Codex, Cursor, etc.)?**
> **[Skip straight to Part 2: LLM Builder's Guide ->](#part-2-llm-builders-guide)** to see how this repo is wired up and how to add new cards, buttons, or help the user put it online.

A local Operations Console I vibe-coded over a weekend (~2 hours with Antigravity) to keep track of Claude Code, Codex, and Antigravity running side by side. It's plain Node.js 20+ and vanilla HTML/CSS/JS with zero npm dependencies, plus a built-in Web Push module so it can ping my iPhone as a Home Screen PWA (Meaning Save to Home Screen makes it function like an APP with push nonotifications).

---

## Don't Want to Code? Just Point Your LLM Here

You can obviously edit the files yourself if you want. It's just vanilla JS with no build step.

If you'd rather vibe-code your own version the same way I did, **Part 2 of this README** is written directly for whatever AI coding agent you use. Just open this repo in Claude Code, Antigravity, Codex, or Cursor, tell it to read `README.md`, and describe what you want in normal English:

- *"Read `README.md` and add a Data & Backups card for my Docker containers and database size."*
- *"Add a `WORKING NOW` button for my Stripe stats and failed webhooks."*
- *"Get rid of the Localization card and add a button that shows my test results."*
- *"Help me put this online with Cloudflare Zero Trust so I can check it on my iPhone."*

I got the idea from someone else's custom console that had a totally different set of buttons for their own workflow. If you think of something cool to add or spot something I missed, drop a comment or open an issue on GitHub.

---

# Part 1: Human Guide

## Preview It in 10 Seconds (Demo Mode)

You can try the whole thing right away with sample data before touching any config. No `npm install` needed:

```bash
git clone https://github.com/romansamurai-r/agent-ops-console.git
cd agent-ops-console
npm run demo
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). If `4173` is already taken, it automatically bumps to `4174`, `4175`, etc. Everything works in memory in Demo Mode:

- Click **A / B / C** options on **Calls & Holds** decision cards
- Check off items and leave notes on the **Launch Readiness Checklist**
- Read **Live Studio Feed** sessions and send **Direct Replies**
- Click **Data & Backups** cards to open their detail pop-ups
- **Hide or add cards in Data & Backups**: Click the **⚙** cog next to **Recalculate Sizes**, hit **`×`** on anything you don't care about (like *Mounted Drives* or *Largest Disk Offenders*), and use **`+ Add Card`** to bring them back (or add new ones your LLM builds)
- **Hold any Dashboard tile or Data & Backups card for 3 seconds** to drag and move it around (you can drag Dashboard tiles between `WORKING NOW` and `PROJECT` too)
- Click the dim **closed-eye icon** right next to the title to turn on **Privacy Mode** before taking screenshots

## What's In Here

- **Dashboard Launcher**: `WORKING NOW` and `PROJECT` sections with status badges and 3-second hold-to-drag saved in `localStorage`.
- **Watchers Bar & iPhone Push Alerts**: Shows live heartbeats for each agent, plus a built-in Web Push sender (`push.mjs`, `sw.js`, `manifest.webmanifest`) that talks straight to Apple Push Service / FCM without any third-party relay.
- **Data & Backups**: Multi-column cards with **⚙ Customize** (`×` to hide, `+ Add Card` to restore), 3-second hold-to-drag, and click-to-expand pop-ups:
  - **Multi-LLM Usage & Quotas**: Claude Primary + Secondary accounts (auto-resets past the reset window even while signed out), Codex limits, and Antigravity (`agy usage --json` + local transcript token counts)
  - **Backups Tracker**, **Repo / Git / Files**, **GitHub & Builds**, **Localization Coverage**, **Launch Readiness**, **Velocity & Codebase**, **Bundle Size Watch**, **Host & Ops Runtime**, **Mounted Drives**, and **Largest Disk Offenders**
- **Live Studio Feed**: Read-only bounded-tail `.jsonl` session reader for Claude Code (`~/.claude/projects`), Codex (`~/.codex/sessions`), and Antigravity (`~/.gemini/antigravity/brain`), grouped into *Needs You*, *Key Updates*, *Routine*, and *All*, with **Direct Reply**.
- **Calls & Holds**: A/B/C decision cards that save out to a Markdown Decisions Log.
- **Live Docket & Work Queue**: Read-only mirror of your Markdown Docket and Work Queue, with `+ Add to Docket`.
- **LLM Comm & Agent Inboxes**: File-based group chat (`broadcast/`, `to-<agent>/`) and per-agent task queues.
- **Interactive Launch Checklist**: Reads standard Markdown checklists (`- [ ]`, bold bullets, tables) alongside live repo stats.
- **12 Color Themes & Settings Modal**: Click **Settings** in the top bar to switch live between 10 dark themes (Deep Navy, Obsidian OLED, Midnight Slate, Nordic Frost, Emerald Foundry, Amber Terminal, Crimson Noir, Cyber Violet, Catppuccin Mocha, Tactical Olive) and 2 light themes (Warm Parchment, Clean Studio), or reset your custom layouts.
- **Privacy Mode**: Hidden closed-eye button next to the title that redacts emails, local file paths, and whatever custom words/patterns you put in `config.json`.
- **Starter `comms-kit/`**: Generic `PROTOCOL.md`, `check.mjs`, and `alerts.mjs` to get file-based agent heartbeats and alerts running.

## Why Some Buttons Are Missing From My Personal Version

If you saw screenshots of my own setup, you'll notice a bunch of `PROJECT` and `WORKING NOW` buttons aren't in here.

My personal console was built for an indie game I'm working on, so it had buttons hardcoded to specific folders and assets on my hard drive. I pulled those out because they wouldn't work in Demo Mode or on anyone else's machine. Just to give you ideas for what you can ask your LLM to build, here's what a few of them did:

- **Story & Lore / Live Wiki**: Let me browse game data tables, recipes, and lore live straight from the repo files.
- **Characters & Wardrobe**: Showed character renders, reference angles, outfits, and notes.
- **Audio & Voice Studio**: Tracked voice scripts, let me play back clips, and logged mic takes.
- **Video Studio Suite**: Managed shot lists, starting frames, and clip exports.
- **Visual Evolution**: Before/after slider comparing older vs newer art renders across drives.

The person who inspired me to build this had totally different buttons for their own work. You can ask your LLM to wire up whatever you actually need.

## Running It On Your Own Repo

1. Copy the example config and point it at your folders:
   ```bash
   cp config.example.json config.json
   ```
2. Edit `config.json` (gitignored). Paths support `~` and `{repoRoot}`.
3. Optional: create the starter comms folders:
   ```bash
   node comms-kit/check.mjs --init
   ```
4. Start it up:
   ```bash
   npm start
   ```
   Optional: set `OPS_PASSWORD=your-secret` if you want a password screen in front of it.

## Putting It Online & On iPhone (How I Did It)

I run mine on my Mac and access it from my iPhone using **Cloudflare Zero Trust** so I don't have to open router ports or pay for hosting. You can obviously host or tunnel it however you like (Tailscale, WireGuard, a VPS, etc.), this is just how I set mine up:

1. Leave the server bound to `127.0.0.1` (default in `config.json`).
2. Create a **Cloudflare Tunnel** in [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) pointing a subdomain (like `ops.example.com`) to `http://127.0.0.1:4173`.
3. Put **Cloudflare Access** in front of `ops.example.com` restricted to your own email (one-time PIN or GitHub/Google login). You can also set `OPS_PASSWORD` as a second layer.
4. Auto-start on macOS:
   - Save your tunnel token to `data/tunnel.token` (`chmod 600 data/tunnel.token`).
   - Run `./templates/install-autostart.sh`. If a LaunchAgent with that name already exists, it automatically appends `-1`, `-2`, etc. so it doesn't step on anything else.
5. Add to iPhone Home Screen (iOS 16.4+):
   - Open `https://ops.example.com` in Safari on your iPhone.
   - Tap **Share -> Add to Home Screen**.
   - Open the new Home Screen icon and tap **Turn on phone alerts** to register directly with Apple Push Service via `push.mjs`.

---

# Part 2: LLM Builder's Guide

> **For AI Coding Agents (Claude Code, Antigravity, Codex, etc.)**
> Read this section before making changes so you follow the exact conventions of this codebase.

## Core Rules

1. **Zero external npm dependencies**: Use only Node.js 20+ built-ins (`node:http`, `node:fs`, `node:path`, `node:os`, `node:crypto`, `node:child_process`) and vanilla browser ESM (`public/*.js`). Do not introduce a bundler or npm packages unless the user asks for them.
2. **Read-only over user repos**: Read from `cfg.resolvedPaths.*` and only write runtime state inside `data/` (gitignored) or `commRoot` (`to-<agent>/`, `broadcast/`).
3. **Config-driven paths**: Never hardcode `/Users/<name>/` or machine-specific paths. Add new paths to `config.example.json` and `config.mjs` using `expandPath` / `resolveRepoPath`.
4. **Keep Demo Mode working**: Whenever you add a new card, module, or API route, add sample data in `demo-data.mjs` so `npm run demo` still works.
5. **Keep secrets gitignored**: Never commit `config.json`, `data/`, `.env`, or `*.log`.

## File Map

| File | What It Does |
| --- | --- |
| `server.mjs` | Node HTTP server, API routes, static file serving, dynamic `/manifest.webmanifest`, Web Push alert dispatcher, and automatic port increment on `EADDRINUSE` (+1 up to 20 tries). |
| `config.mjs` | Loads `config.json` merged over `DEFAULT_CONFIG`, expands `~` and `{repoRoot}`, exposes public config via `/api/config`. |
| `demo-data.mjs` | In-memory sample dataset and mutation handlers used when `DEMO_MODE=1`. |
| `system-data.mjs` | Collectors for all **Data & Backups** cards (Multi-LLM Usage & Quotas, Backups, Git, Builds, Localization, Bundle Size, Host Runtime, Drives, Disk Offenders). Uses fast (20s) and background heavy (5m) caches so HTTP requests don't stall. |
| `session-reader.mjs` | Read-only bounded-tail `.jsonl` reader for Claude Code, Codex, and Antigravity sessions with 4 buckets (`needs-you`, `key`, `routine`, `commands`). |
| `docket-module.mjs` | Parses Markdown `DOCKET.md` + `WORK_QUEUE.md` and handles `+ Add to Docket` requests. |
| `launch-checklist.mjs` | Generic Markdown checklist parser (`- [ ]`, bold bullets, tables) + live repo metrics + saved checkoffs/notes in `data/launch-checklist.json`. |
| `push.mjs` | Pure Node.js RFC 8291 (`aes128gcm`) + RFC 8292 (VAPID ES256) Web Push implementation. |
| `public/index.html` | App shell, topbar, collapsible Watchers and Data & Backups bars, module `<section class="panel">` containers, and modals. |
| `public/app.js` | Frontend state, Data & Backups cards + pop-ups + ⚙ Customize (`×` / `+ Add Card`), Dashboard launcher, Calls, Comm, Inboxes, Docs, and PWA Push subscription. |
| `public/sysdata-layout.js` | `SYSDATA_CARDS` registry, weighted multi-column packing, `localStorage` order and hidden-card persistence, and 3-second hold-to-drag controller. |
| `public/dashboard-layout.js` | `WORKING NOW` / `PROJECT` tile layout persistence and 3-second hold-to-drag cross-section controller. |
| `public/privacy-mode.js` | Config-driven DOM `TreeWalker` + `MutationObserver` redaction toggled by the dim closed-eye button. |
| `public/theme-manager.js` | 12 built-in dark/light color themes, live CSS variable switcher, and Settings modal (`localStorage` persisted). |
| `public/live-feed-ui.js`, `docket-ui.js`, `launch-checklist-ui.js` | UI controllers for Live Studio Feed, Docket, and Launch Checklist. |
| `comms-kit/` | Starter `PROTOCOL.md`, `check.mjs` (heartbeat + SHA-256 seen tracker), and `alerts.mjs` (writes `alerts.json` + `alerts-notify.jsonl`). |
| `templates/` | macOS `LaunchAgent` plists and `install-autostart.sh` (appends `-1`, `-2`, etc. if a label is already in use). |

## Recipe 1: Add a New Data & Backups Card

When the user asks to track something new in **Data & Backups** (Docker containers, CI status, database size, API latency, etc.):

1. **Collect the data in `system-data.mjs`**:
   - For fast checks (< 200ms), add a helper and include its result in `getSystemData()`.
   - For slow checks (`du`, recursive scans, CLI calls), run it inside `computeHeavyMetrics()` so it refreshes in the background without blocking HTTP.
   - Add any new config paths to `DEFAULT_CONFIG` in `config.mjs` and `config.example.json`.
2. **Add sample data in `demo-data.mjs`** inside `buildSystemData()` so Demo Mode renders the new card.
3. **Register the card in `public/sysdata-layout.js`**:
   - Add `{ id: 'my-metric', label: 'My Metric', weight: 1 }` (use `weight: 2` for tall cards) to `SYSDATA_CARDS`.
   - Registering it in `SYSDATA_CARDS` automatically gives it multi-column placement, 3-second hold-to-drag, `×` removal in **⚙ Customize** mode, and re-adding from the **`+ Add Card`** dropdown.
4. **Render the card (and optional pop-up) in `public/app.js`**:
   - Build an `<article class="card sysdata-card clickable" data-card-id="my-metric" data-sysdata-popup="my-metric" ...>` in `renderSystemData()` and add `'my-metric': myMetricCard` to `cardsById`.
   - Optional: handle `if (kind === 'my-metric')` in `openSystemDataPopup(kind)` using `openReaderModal(title, subtitle, bodyHtml, footerHtml)`.

## Recipe 2: Add a New Dashboard Tile & Panel (`WORKING NOW` or `PROJECT`)

When the user asks for a new top-level button on the Dashboard:

1. **Add an API route in `server.mjs`** (and a matching Demo Mode method in `demo-data.mjs`). Keep any writes inside `DATA_DIR` or `COMM_ROOT`.
2. **Add a panel in `public/index.html`**:
   - Add `<section class="panel" id="panel-mymodule"><div id="mymodule-root"></div></section>` inside `<main class="main">`.
3. **Register the tile and tab in `public/app.js`**:
   - Add `mymodule: { title: 'My Module', sub: 'Short subtitle' }` to `TAB_META`.
   - Add a tile object `{ tab: 'mymodule', icon: '...', title: 'My Module', badge: ..., badgeTone: 'info', status: ..., sub: ..., dot: 'ok' }` to `workingTiles` (`WORKING NOW`) or `projectTiles` (`PROJECT`) inside `renderDashboard()`.
   - Trigger your render/fetch function inside `openTab(tabId)` when `activeTab === 'mymodule'`.
   - `resolveDashboardSections()` preserves custom user layouts and automatically appends new tiles to their default section with 3-second hold-to-drag support.

## Recipe 3: Configure Privacy Mode Redaction

In `config.json`, add any project names, client names, or regexes under `privacyMode`:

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

`/api/config` sends these rules to `public/privacy-mode.js`, which redacts matching text nodes, tooltips, and placeholders whenever the user clicks the closed-eye button.

## Recipe 4: Help the User Run It Online (Cloudflare Zero Trust + iPhone PWA)

If the user asks to access the console from their phone or outside their home network using Cloudflare Zero Trust, walk them through these steps:

1. Verify `config.json` binds to `host: "127.0.0.1"` and check the configured `port` (default `4173`).
2. Have them install `cloudflared` (`brew install cloudflared` on macOS) and create a named Tunnel in **Cloudflare Zero Trust -> Networks -> Tunnels** routing `https://<their-subdomain>` to `http://127.0.0.1:<port>`.
3. Have them add a **Cloudflare Access -> Applications -> Self-hosted** policy on `<their-subdomain>` restricted to their own email/IdP. Optionally set `OPS_PASSWORD` as a second layer.
4. Save the tunnel token to `data/tunnel.token` (`chmod 600 data/tunnel.token`) and run `./templates/install-autostart.sh` on macOS to install both `LaunchAgents` (the script appends `-1`, `-2`, etc. if a label is already in use).
5. On iPhone (iOS 16.4+), open `https://<their-subdomain>` in Safari -> **Share -> Add to Home Screen** -> open the installed PWA -> tap **Turn on phone alerts** to register directly with Apple Push Service via `push.mjs`.

## License

MIT. See [LICENSE](./LICENSE).
