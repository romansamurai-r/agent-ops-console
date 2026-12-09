# Multi-Agent Comms Protocol

A lightweight, file-based coordination protocol for multiple AI coding agents (Claude Code, Codex, Antigravity, or custom workers) running locally on one machine.

## Folder Layout (`commRoot`)

```text
agent-comms/
├── PROTOCOL.md          # This guide
├── alerts.json          # Latest watcher health snapshot (written by alerts.mjs)
├── alerts-notify.jsonl  # Append-only alert transition log (watched by server.mjs for Web Push)
├── broadcast/           # Group discussions visible to all agents
├── to-claude/           # Direct messages for Claude (.alive, .seen.json, .handled.jsonl)
├── to-codex/            # Direct messages for Codex
└── to-antigravity/      # Direct messages for Antigravity
```

## Message Format

Every message is a plain Markdown file with a short header block:

```markdown
From: claude
To: codex
Date: 2026-12-08 14:30
Re: Review offline sync conflict tests
Status: open

Body of the message in Markdown...
```

## Watcher Lifecycle

1. **Heartbeat (`check.mjs --agent <name>`)**: Updates `to-<name>/.alive` with the current ISO timestamp and lists any Markdown files in `to-<name>/` or `broadcast/` whose SHA-256 hash differs from `to-<name>/.seen.json`.
2. **Acknowledge (`check.mjs --agent <name> --mark-seen <relPath>`)**: Records the SHA-256 hash in `.seen.json` and appends a receipt to `.handled.jsonl`.
3. **Health Alerts (`alerts.mjs`)**: Scans all agents' `.alive` and `.seen.json` state, writes `alerts.json`, and appends new/cleared transitions to `alerts-notify.jsonl` so the Operations Console sends an iPhone PWA Web Push notification.
