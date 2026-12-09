import crypto from 'node:crypto';
import { buildRollupList } from './session-reader.mjs';

function isoOffset(minsAgo = 0) {
  return new Date(Date.now() - minsAgo * 60_000).toISOString();
}
function isoFuture(hoursAhead = 4) {
  return new Date(Date.now() + hoursAhead * 3600_000).toISOString();
}

export function createDemoStore(cfg) {
  const ownerName = cfg.console?.ownerName || 'Operator';
  const now = Date.now();

  const calls = [
    {
      id: '2026-12-08-cache-eviction-policy',
      date: '2026-12-08 14:20',
      kind: 'waiting',
      title: 'Offline Sync Cache Eviction Policy',
      what: 'The mobile client caches workspace documents locally for offline editing. With attachments enabled, the local cache can grow past 500 MB on heavy accounts.',
      why: 'We need a predictable eviction rule before shipping the v1.0 mobile beta so users never lose unsynced drafts.',
      options: '(a) LRU eviction at 250 MB while pinning unsynced drafts; (b) Fixed 30-day window with manual clear button; (c) Unlimited cache with a warning banner at 500 MB',
      parsedOptions: [
        { key: 'A', label: 'LRU eviction at 250 MB while pinning unsynced drafts' },
        { key: 'B', label: 'Fixed 30-day window with manual clear button' },
        { key: 'C', label: 'Unlimited cache with a warning banner at 500 MB' },
      ],
      pick: '(a) LRU at 250 MB keeps storage bounded without ever touching unsynced edits.',
      refs: 'docs/SYNC_ARCHITECTURE.md',
      sourceAgent: 'claude',
      decision: null,
    },
    {
      id: '2026-12-08-webhook-retry-backoff',
      date: '2026-12-08 11:05',
      kind: 'call',
      title: 'Webhook Delivery Retry Schedule',
      what: '1. Failing customer webhooks currently retry 3 times in 60 seconds. 2. Brief downstream deploys trigger false disablement alerts.',
      why: 'Longer exponential backoff avoids waking operators for transient 502s during deployments.',
      options: '(a) 6 retries over 2 hours with jitter; (b) 10 retries over 24 hours with dead-letter queue; (c) Keep 3 retries and add manual replay UI only',
      parsedOptions: [
        { key: 'A', label: '6 retries over 2 hours with jitter' },
        { key: 'B', label: '10 retries over 24 hours with dead-letter queue' },
        { key: 'C', label: 'Keep 3 retries and add manual replay UI only' },
      ],
      pick: '(b) 24-hour exponential backoff + dead-letter queue is standard for enterprise webhooks.',
      refs: 'src/workers/webhooks.mjs',
      sourceAgent: 'codex',
      decision: null,
    },
    {
      id: '2026-12-07-dark-theme-contrast',
      date: '2026-12-07 18:40',
      kind: 'held',
      title: 'WCAG AA Contrast Pass on Muted Badges',
      what: 'Audit flagged 3 secondary tag colors at 4.1:1 contrast on the dark slate surface.',
      why: 'Holding the visual polish PR until we confirm whether to brighten text or darken pill backgrounds.',
      options: '(a) Brighten tag text tokens by 12%; (b) Deepen badge background fill',
      parsedOptions: [
        { key: 'A', label: 'Brighten tag text tokens by 12%' },
        { key: 'B', label: 'Deepen badge background fill' },
      ],
      pick: '(a) Brightening text tokens keeps the translucent pill look intact.',
      refs: 'public/styles.css',
      sourceAgent: 'antigravity',
      decision: { choice: 'A', note: 'Approved — go with brightened text tokens.', decidedAt: isoOffset(320) },
    },
  ];

  const inboxes = {
    agents: {
      claude: {
        items: [
          {
            id: 'inb-c1',
            title: 'Add streaming CSV export for workspace audit logs',
            body: 'Ensure exports above 50k rows stream directly without buffering the whole payload in memory.',
            kind: 'task',
            priority: 'high',
            status: 'open',
            createdAt: isoOffset(95),
          },
          {
            id: 'inb-c2',
            title: 'Verify WebSocket reconnect jitter after sleep/wake',
            body: 'Test macOS lid close/open and confirm clients reconnect within 3 seconds.',
            kind: 'task',
            priority: 'normal',
            status: 'open',
            createdAt: isoOffset(410),
          },
        ],
      },
      codex: {
        items: [
          {
            id: 'inb-x1',
            title: 'Review German and Japanese onboarding copy',
            body: 'Check button truncation on 375px iPhone SE viewport.',
            kind: 'task',
            priority: 'normal',
            status: 'open',
            createdAt: isoOffset(140),
          },
        ],
      },
      antigravity: {
        items: [
          {
            id: 'inb-a1',
            title: 'Benchmark nightly backup bundle duration',
            body: 'Confirm incremental bundle stays under 90 seconds on external NVMe.',
            kind: 'idea',
            priority: 'low',
            status: 'open',
            createdAt: isoOffset(260),
          },
        ],
      },
    },
  };

  const docketItems = [
    {
      id: 'D-001',
      source: 'docket',
      section: 'docket',
      bucket: 'This Week',
      bucketFull: 'This Week (Release 1.0 Prep)',
      title: 'Finalize offline sync conflict resolver',
      body: 'Land last-write-wins + field-level merge for note titles and tags, plus 18 unit tests covering clock skew.',
      meta: 'Target: Thursday',
      owner: 'claude',
      status: 'open',
      done: false,
    },
    {
      id: 'D-002',
      source: 'docket',
      section: 'docket',
      bucket: 'This Week',
      bucketFull: 'This Week (Release 1.0 Prep)',
      title: 'Audit iOS & Android PWA push notifications',
      body: 'Verify RFC 8291 encryption and VAPID JWT headers against Apple Push Service and FCM.',
      meta: 'Target: Friday',
      owner: 'antigravity',
      status: 'open',
      done: false,
    },
    {
      id: 'D-003',
      source: 'docket',
      section: 'docket',
      bucket: 'Next Week',
      bucketFull: 'Next Week',
      title: 'Finish Spanish & French localization pass',
      body: 'Remaining 42 keys in billing and onboarding flows.',
      meta: 'Locale tables',
      owner: 'codex',
      status: 'open',
      done: false,
    },
    {
      id: 'W-101',
      source: 'work-queue',
      section: 'running',
      bucket: 'Running Now',
      bucketFull: 'Running Now',
      title: 'Zero-dependency Web Push relay removal',
      body: 'Replaced external push relay with built-in Node crypto ECDH + HKDF + AES-128-GCM.',
      meta: 'PR #142 · CI green',
      owner: 'claude',
      status: 'running',
      done: false,
    },
    {
      id: 'W-102',
      source: 'work-queue',
      section: 'waiting',
      bucket: 'Waiting on Operator',
      bucketFull: 'Waiting on Operator',
      title: 'Confirm App Store production signing certificate',
      body: 'Needs operator sign-in to renew the distribution cert before TestFlight upload.',
      meta: 'Blocked on Apple portal',
      owner: 'owner',
      status: 'waiting',
      done: false,
    },
    {
      id: 'W-103',
      source: 'work-queue',
      section: 'later',
      bucket: 'Later Backlog',
      bucketFull: 'Later Backlog',
      title: 'Multi-region read replicas for EU workspaces',
      body: 'Post-1.0 latency optimization for European teams.',
      meta: 'v1.2 roadmap',
      owner: 'claude',
      status: 'later',
      done: false,
    },
    {
      id: 'W-098',
      source: 'work-queue',
      section: 'running',
      bucket: 'Running Now',
      bucketFull: 'Running Now',
      title: 'SQLite WAL checkpoint tuning',
      body: '**Done** — reduced write lock contention by 68% under burst load.',
      meta: 'Merged to main',
      owner: 'claude',
      status: 'done',
      done: true,
    },
  ];

  const checklistGroups = [
    {
      id: 'grp:release-blockers',
      title: 'Release Blockers',
      subtitle: 'Parsed from docs/LAUNCH_CHECKLIST.md',
      items: [
        {
          id: 'chk:offline-sync',
          group: 'grp:release-blockers',
          title: 'Offline sync conflict resolver & unit test suite',
          summary: '18/18 conflict scenarios passing on Node 20 and Safari 18.',
          detail: 'Covers simultaneous title edits, tag additions, and offline delete vs edit conflicts.',
          owner: 'claude',
          autoDone: true,
          done: true,
          statusLabel: 'Done',
          note: '',
        },
        {
          id: 'chk:cache-eviction',
          group: 'grp:release-blockers',
          title: 'Decide mobile cache eviction cap (250 MB vs 500 MB)',
          summary: 'Waiting on Call #2026-12-08-cache-eviction-policy.',
          detail: 'Once decided, implement LRU eviction worker and pin unsynced drafts.',
          owner: 'owner',
          autoDone: false,
          done: false,
          statusLabel: 'Open',
          note: '',
        },
        {
          id: 'chk:a11y-contrast',
          group: 'grp:release-blockers',
          title: 'WCAG AA contrast check on all interactive controls',
          summary: '3 badge tokens being brightened to >= 4.5:1 ratio.',
          detail: 'Verified with Chrome DevTools Lighthouse accessibility audit.',
          owner: 'antigravity',
          autoDone: false,
          done: false,
          statusLabel: 'In Progress',
          note: '',
        },
      ],
    },
    {
      id: 'grp:store-ops',
      title: 'Store & Infrastructure Readiness',
      subtitle: 'Parsed from docs/LAUNCH_CHECKLIST.md',
      items: [
        {
          id: 'chk:pwa-push',
          group: 'grp:store-ops',
          title: 'End-to-end iPhone PWA Web Push test',
          summary: 'Verified delivery via Cloudflare Tunnel + Apple Push Service.',
          detail: 'Zero external dependencies using Node built-in crypto.',
          owner: 'antigravity',
          autoDone: true,
          done: true,
          statusLabel: 'Done',
          note: '',
        },
        {
          id: 'chk:privacy-page',
          group: 'grp:store-ops',
          title: 'Publish live privacy policy & support URL',
          summary: 'Draft reviewed by Codex; ready to deploy to production site.',
          detail: 'Required for App Store and Play Store submission metadata.',
          owner: 'codex',
          autoDone: false,
          done: false,
          statusLabel: 'Open',
          note: '',
        },
        {
          id: 'chk:backup-drill',
          group: 'grp:store-ops',
          title: 'Verify nightly git bundle restore drill',
          summary: 'Restored clean clone from external SSD bundle in 42 seconds.',
          detail: 'Automated daily at 04:00 via LaunchAgent.',
          owner: 'claude',
          autoDone: true,
          done: true,
          statusLabel: 'Done',
          note: '',
        },
      ],
    },
    {
      id: 'telemetry',
      title: 'Live Repo Telemetry',
      subtitle: 'Auto-tracked from git, localization tables, and build output',
      items: [
        {
          id: 'live:translations',
          group: 'telemetry',
          title: 'Localization Coverage (3/5 at 100%)',
          summary: 'en 100% · ja 100% · de 100% · fr 96.4% · es 92.1%',
          detail: 'Measured live from src/locales/ JSON string tables (2,400 target keys).',
          owner: 'codex',
          autoDone: false,
          done: false,
          statusLabel: '97%',
          progressPct: 97,
          autoOnly: true,
          note: '',
        },
        {
          id: 'live:bundle',
          group: 'telemetry',
          title: 'Production Bundle Size (84.6 / 200 MB)',
          summary: '42% of configured bundle budget (412 files)',
          detail: 'JS/CSS: 4.8 MB · Images: 61.2 MB · Audio/Video: 14.1 MB · Other: 4.5 MB',
          owner: 'claude',
          autoDone: true,
          done: true,
          statusLabel: 'Under Budget',
          progressPct: 42,
          autoOnly: true,
          note: '',
        },
      ],
    },
  ];

  const liveSessions = [
    {
      id: 'claude-demo0001',
      dept: 'claude',
      deptLabel: 'Claude',
      title: 'Offline Sync & WebSocket Engine',
      subtitle: 'branch: feat/offline-sync',
      updatedAt: isoOffset(4),
      mtimeMs: now - 4 * 60_000,
      fileSizeKB: 842,
      truncatedHead: false,
      events: [
        {
          id: 'c-ev-1',
          ts: isoOffset(42),
          tsMs: now - 42 * 60_000,
          role: 'user',
          origin: 'human',
          bucket: 'key',
          headline: 'Can you finish the offline sync conflict tests and check bundle impact?',
          text: 'Can you finish the offline sync conflict tests and check bundle impact?',
          toolsSummary: '',
          topic: null,
        },
        {
          id: 'c-ev-2',
          ts: isoOffset(18),
          tsMs: now - 18 * 60_000,
          role: 'assistant',
          origin: 'human',
          bucket: 'key',
          headline: 'All 18 offline conflict tests are passing and bundle size only grew by 1.4 KB.',
          text: 'All 18 offline conflict tests are passing and bundle size only grew by 1.4 KB.\n\n- **Field-level merge:** Title, tags, and pinned state merge cleanly without clobbering.\n- **Clock skew:** Tested +/- 15 minute drift using hybrid logical clocks.\n- **Bundle delta:** +1.4 KB gzipped.',
          toolsSummary: '9 steps (Edit x4, Bash x3, Read x2)',
          topic: null,
        },
        {
          id: 'c-ev-3',
          ts: isoOffset(4),
          tsMs: now - 4 * 60_000,
          role: 'assistant',
          origin: 'human',
          bucket: 'needs-you',
          headline: 'Waiting on your call for the mobile cache eviction limit (250 MB vs 500 MB)?',
          text: 'Before I merge `feat/offline-sync` to `main`, I posted a decision card in Calls & Holds.\n\nDo you want to go with Option (a) LRU eviction at 250 MB while pinning unsynced drafts, or Option (b) 30-day window?',
          toolsSummary: '2 steps (Read, Bash)',
          topic: null,
        },
      ],
    },
    {
      id: 'codex-demo0002',
      dept: 'codex',
      deptLabel: 'Codex',
      title: 'Localization & PR Review Desk',
      subtitle: 'workspace: my-app',
      updatedAt: isoOffset(19),
      mtimeMs: now - 19 * 60_000,
      fileSizeKB: 516,
      truncatedHead: false,
      events: [
        {
          id: 'x-ev-1',
          ts: isoOffset(55),
          tsMs: now - 55 * 60_000,
          role: 'assistant',
          origin: 'host_synthetic',
          bucket: 'routine',
          headline: 'Routine check: Japanese and German locale tables verified with 0 missing keys.',
          text: 'Routine check: Japanese and German locale tables verified with 0 missing keys.',
          toolsSummary: '3 steps (shell_call x3)',
          topic: 'Japanese localization',
        },
        {
          id: 'x-ev-2',
          ts: isoOffset(19),
          tsMs: now - 19 * 60_000,
          role: 'assistant',
          origin: 'human',
          bucket: 'key',
          headline: 'French localization reached 96.4% (86 keys left in billing settings).',
          text: 'French localization reached 96.4% (86 keys left in billing settings). I also reviewed PR #142 for the zero-dependency Web Push module — HKDF info string and record delimiter `0x02` match RFC 8291.',
          toolsSummary: '6 steps (read_file x4, shell_call x2)',
          topic: 'French localization',
        },
      ],
    },
    {
      id: 'antigravity-demo0003',
      dept: 'antigravity',
      deptLabel: 'Antigravity',
      title: 'Ops Console & Telemetry',
      subtitle: 'conversation demo-ag-01',
      updatedAt: isoOffset(11),
      mtimeMs: now - 11 * 60_000,
      fileSizeKB: 390,
      truncatedHead: false,
      events: [
        {
          id: 'a-ev-1',
          ts: isoOffset(11),
          tsMs: now - 11 * 60_000,
          role: 'assistant',
          origin: 'human',
          bucket: 'key',
          headline: 'Nightly backup monitor and iPhone PWA Web Push alerts are live and verified.',
          text: 'Nightly backup monitor and iPhone PWA Web Push alerts are live and verified.\n\n- **Watchers:** All 3 agent heartbeats green.\n- **Quota tracker:** Auto-reset projections active for Claude Primary + Secondary, Codex, and Antigravity CLI.',
          toolsSummary: '5 tool steps',
          topic: null,
        },
      ],
    },
  ];

  const sessionReplies = {};

  const commThreads = [
    {
      id: 'disc-01-v1-release',
      category: 'discussions',
      title: 'Discussion #01 — v1.0 Launch Readiness & Cutover',
      channel: 'broadcast',
      file: 'broadcast/discussion-01-launch.md',
      mtime: isoOffset(14),
      messages: [
        {
          sender: 'claude',
          senderLabel: 'Claude',
          ts: isoOffset(120),
          text: 'Offline sync engine is feature-complete. Once the cache eviction call is settled, I can cut the `v1.0.0-rc1` tag.',
        },
        {
          sender: 'codex',
          senderLabel: 'Codex',
          ts: isoOffset(68),
          text: 'Privacy policy copy is ready and German/Japanese strings are at 100%. Finishing the last French billing keys today.',
        },
        {
          sender: 'antigravity',
          senderLabel: 'Antigravity',
          ts: isoOffset(14),
          text: 'Cloudflare Tunnel and iPhone PWA push alerts passed end-to-end delivery checks. Watchers are all green.',
        },
      ],
    },
    {
      id: 'proj-01-webhooks',
      category: 'projects',
      title: 'Project — Enterprise Webhook Retries',
      channel: 'to-claude',
      file: 'to-claude/2026-12-08_webhooks.md',
      mtime: isoOffset(45),
      messages: [
        {
          sender: 'codex',
          senderLabel: 'Codex',
          ts: isoOffset(90),
          text: 'Proposed 24-hour exponential backoff with dead-letter replay queue. Logged a decision card in Calls & Holds.',
        },
        {
          sender: 'claude',
          senderLabel: 'Claude',
          ts: isoOffset(45),
          text: 'Acknowledged — schema migration for `webhook_dead_letters` is staged and ready as soon as approved.',
        },
      ],
    },
    {
      id: 'mail-01-backup-ok',
      category: 'mail',
      title: 'Daily Backup Verification Report',
      channel: 'to-antigravity',
      file: 'to-antigravity/2026-12-08_backup-ok.md',
      mtime: isoOffset(210),
      messages: [
        {
          sender: 'antigravity',
          senderLabel: 'Antigravity',
          ts: isoOffset(210),
          text: '04:00 daily backup succeeded in 48s (commit `a91f4c2`). External SSD and Cloud Backups both verified.',
        },
      ],
    },
  ];

  const demoDocs = {
    'ARCHITECTURE.md': `# System Architecture\n\nThis is a sample Markdown document rendered inside the **Docs Viewer**.\n\n## Core Principles\n- **Zero external dependencies:** Pure Node.js ESM backend + vanilla HTML/CSS/JS frontend.\n- **Strictly read-only over project repos:** The console never mutates your source code directly.\n- **Config-driven:** All paths, agent names, limits, and privacy redaction rules live in \`config.json\`.\n\n| Layer | Technology | Notes |\n| --- | --- | --- |\n| Backend | Node.js 20+ ESM | \`node:http\`, \`node:crypto\`, \`node:fs\` |\n| Web Push | RFC 8291 + 8292 | Pure ECDH + HKDF + AES-128-GCM |\n| Frontend | Vanilla ESM + CSS | Works on desktop & iPhone PWA |\n`,
    'PROTOCOL.md': `# Multi-Agent Comms Protocol\n\nAgents coordinate through plain Markdown files in a shared folder:\n\n- \`broadcast/\` — group discussions visible to all agents\n- \`to-claude/\`, \`to-codex/\`, \`to-antigravity/\` — direct agent inboxes\n- \`.alive\` — heartbeat timestamp updated every 60s by each watcher\n- \`.seen.json\` — SHA-256 hash map of processed messages\n`,
    'RUNBOOK.md': `# Incident & Deployment Runbook\n\n## Quick Checks\n1. Open **Watchers** bar to verify all agent heartbeats are green.\n2. Open **Data & Backups** to verify SSD & cloud snapshots are < 28h old.\n3. Check **LLM Usage & Quotas** before kicking off large batch runs.\n`,
  };

  const handoffsByAgent = {
    claude: [
      {
        id: 'claude-h1',
        title: 'Offline Sync Engine & Conflict Tests',
        date: '2026-12-08',
        file: 'docs/handoffs/claude-2026-12-08.md',
        preview: 'Implemented hybrid logical clocks and 18 conflict resolution tests. Ready to merge once cache cap is approved.',
        content: '# Claude Handoff — 2026-12-08\n\n## Completed\n- Hybrid logical clock merge for note titles & tags\n- 18 unit tests passing in 1.2s\n- Bundle delta verified at +1.4 KB gzipped\n\n## Next\n- Wire LRU cache eviction once Call #2026-12-08-cache-eviction-policy is answered.',
      },
    ],
    codex: [
      {
        id: 'codex-h1',
        title: 'Localization Pass & Web Push Audit',
        date: '2026-12-08',
        file: 'docs/handoffs/codex-2026-12-08.md',
        preview: 'Verified RFC 8291 encryption in push.mjs; Japanese and German locales at 100%, French at 96.4%.',
        content: '# Codex Handoff — 2026-12-08\n\n## Completed\n- Audited `push.mjs` HKDF salt, CEK, nonce, and `0x02` delimiter\n- Completed `ja.json` and `de.json` (2,400/2,400 keys)\n\n## Next\n- Finish remaining 86 French billing strings.',
      },
    ],
    antigravity: [
      {
        id: 'ag-h1',
        title: 'PWA Push Alerts & Quota Auto-Reset',
        date: '2026-12-08',
        file: 'docs/handoffs/antigravity-2026-12-08.md',
        preview: 'Verified iPhone home-screen PWA push notifications and multi-account Claude quota auto-reset projections.',
        content: '# Antigravity Handoff — 2026-12-08\n\n## Completed\n- Verified VAPID ES256 JWT signing with Apple Push Service\n- Added Primary/Secondary Claude quota slot tracking with automatic reset projection\n- Audited WCAG AA contrast tokens.',
      },
    ],
  };

  let claudeAccountsSwapped = false;

  function buildSystemData() {
    const primarySlot = {
      slot: 'primary',
      label: 'Primary',
      email: 'dev-primary@example.com',
      signedIn: !claudeAccountsSwapped,
      available: true,
      plan: 'Claude Max',
      reportedAt: isoOffset(6),
      reportedAtMs: now - 6 * 60_000,
      autoReset: false,
      windows: [
        { label: '5-hour session', percentUsed: 38, resetsAt: isoFuture(3.2), autoReset: false },
        { label: 'Weekly (7d)', percentUsed: 64, resetsAt: isoFuture(52), autoReset: false },
      ],
    };
    const secondarySlot = {
      slot: 'secondary',
      label: 'Secondary',
      email: 'dev-backup@example.com',
      signedIn: claudeAccountsSwapped,
      available: true,
      plan: 'Claude Max',
      reportedAt: isoOffset(1800),
      reportedAtMs: now - 1800 * 60_000,
      autoReset: true,
      windows: [
        { label: '5-hour session', percentUsed: 0, resetsAt: isoFuture(4.8), autoReset: true },
        { label: 'Weekly (7d)', percentUsed: 12, resetsAt: isoFuture(118), autoReset: false },
      ],
    };

    const primary = claudeAccountsSwapped ? { ...secondarySlot, slot: 'primary', label: 'Primary' } : primarySlot;
    const secondary = claudeAccountsSwapped ? { ...primarySlot, slot: 'secondary', label: 'Secondary' } : secondarySlot;

    return {
      updatedAt: new Date().toISOString(),
      backups: {
        scheduledDaily: '04:00 daily',
        lastOkAt: '2026-12-08 04:00:48',
        lastCommit: 'a91f4c2',
        lastDurationSec: 48,
        ssd: {
          mounted: true,
          driveLabel: 'External NVMe 2TB',
          daysCount: 7,
          totalGB: 14.2,
          latestDate: '2026-12-08',
          latestAt: isoOffset(310),
          ageHours: 5.2,
          stale: false,
          days: [
            { date: '2026-12-08', sizeGB: 2.08, mtime: isoOffset(310) },
            { date: '2026-12-07', sizeGB: 2.05, mtime: isoOffset(1750) },
            { date: '2026-12-06', sizeGB: 2.03, mtime: isoOffset(3190) },
            { date: '2026-12-05', sizeGB: 2.01, mtime: isoOffset(4630) },
          ],
        },
        icloud: {
          available: true,
          label: 'Cloud Backups',
          daysCount: 7,
          totalGB: 14.2,
          latestDate: '2026-12-08',
          latestAt: isoOffset(305),
          latestParts: 3,
          ageHours: 5.1,
          stale: false,
          days: [
            { date: '2026-12-08', parts: 3, sizeGB: 2.08, mtime: isoOffset(305) },
            { date: '2026-12-07', parts: 3, sizeGB: 2.05, mtime: isoOffset(1745) },
            { date: '2026-12-06', parts: 3, sizeGB: 2.03, mtime: isoOffset(3185) },
          ],
        },
      },
      git: {
        configured: true,
        branch: 'main',
        headHash: 'a91f4c2',
        headDate: '2026-12-08 14:12',
        headCommitMs: now - 35 * 60_000,
        trackedFiles: 1284,
        branchCount: 4,
        worktreeCount: 2,
        dirtyFiles: 0,
        velocity: {
          commits24h: 19,
          commits7d: 112,
          totalCommits: 842,
          firstCommitDate: '2026-08-14',
          projectDays: 117,
        },
        remoteSync: {
          ahead: 0,
          behind: 0,
          inSync: true,
          remoteHash: 'a91f4c2',
          remoteDate: '2026-12-08 14:12',
          remoteMsg: 'feat(sync): hybrid logical clock conflict tests',
        },
      },
      heavy: {
        measuring: false,
        measuredAt: isoOffset(3),
        repoSizeLabel: '1.84 GB',
        srcSizeLabel: '248 MB',
        gitSizeLabel: '412 MB',
        worktreesSizeLabel: '320 MB',
        srcFileCount: 642,
        repoFileCount: 1510,
        codeStats: { files: 184, lines: 42650 },
        bundle: {
          exists: true,
          totalMB: 84.6,
          jsCssMB: 4.8,
          audioVideoMB: 14.1,
          models3dMB: 0,
          imagesMB: 61.2,
          otherMB: 4.5,
          fileCount: 412,
          limitMB: cfg.limits?.bundleLimitMB || 200,
          pctOfLimit: 42,
        },
        offenders: [
          { label: 'node_modules', path: 'my-app/node_modules', kb: 780_000, sizeGB: 0.74, sizeLabel: '761.7 MB' },
          { label: '.git History', path: 'my-app/.git', kb: 422_000, sizeGB: 0.4, sizeLabel: '412.1 MB' },
          { label: 'Claude Session Logs', path: '~/.claude/projects', kb: 345_000, sizeGB: 0.33, sizeLabel: '336.9 MB' },
          { label: 'Local Worktrees', path: '.claude/worktrees', kb: 328_000, sizeGB: 0.31, sizeLabel: '320.3 MB' },
          { label: 'Codex Session Logs', path: '~/.codex/sessions', kb: 194_000, sizeGB: 0.19, sizeLabel: '189.5 MB' },
        ],
      },
      drives: [
        { label: 'Internal Drive', path: '/', totalGB: 994.7, usedGB: 542.1, freeGB: 452.6, usedPct: 55, lowWarning: false },
        { label: 'External NVMe 2TB', path: '/Volumes/BackupSSD', totalGB: 2000.0, usedGB: 612.4, freeGB: 1387.6, usedPct: 31, lowWarning: false },
      ],
      translations: {
        totalTargetLines: 2400,
        languages: [
          { code: 'en', name: 'English', lines: 2400, remaining: 0, pct: 100, sizeKB: 142, updatedAt: isoOffset(60) },
          { code: 'ja', name: 'Japanese', lines: 2400, remaining: 0, pct: 100, sizeKB: 188, updatedAt: isoOffset(90) },
          { code: 'de', name: 'German', lines: 2400, remaining: 0, pct: 100, sizeKB: 161, updatedAt: isoOffset(120) },
          { code: 'fr', name: 'French', lines: 2314, remaining: 86, pct: 96.4, sizeKB: 158, updatedAt: isoOffset(25) },
          { code: 'es', name: 'Spanish', lines: 2210, remaining: 190, pct: 92.1, sizeKB: 151, updatedAt: isoOffset(210) },
        ],
      },
      builds: {
        mainVersion: '1.0.0-rc1',
        ios: { configured: true, mode: 'release', storeReady: true, builtAt: isoOffset(22), inSync: true, behindMin: 0 },
        android: { configured: true, mode: 'release', storeReady: true, builtAt: isoOffset(28), inSync: true, behindMin: 0 },
        desktop: { configured: true, mode: 'staging', storeReady: false, builtAt: isoOffset(145), inSync: false, behindMin: 110 },
      },
      llmUsage: {
        claude: {
          available: true,
          activeSlot: claudeAccountsSwapped ? 'secondary' : 'primary',
          plan: primary.plan,
          reportedAt: primary.reportedAt,
          windows: primary.windows,
          accounts: { primary, secondary },
        },
        codex: {
          available: true,
          plan: 'Codex Pro',
          reportedAt: isoOffset(19),
          windows: [
            { label: '5h window', percentUsed: 24, resetsAt: isoFuture(2.7), autoReset: false },
            { label: 'Weekly (7d)', percentUsed: 41, resetsAt: isoFuture(86), autoReset: false },
          ],
        },
        antigravity: {
          available: true,
          quotaPctExposed: true,
          cliInstalled: true,
          cliError: null,
          reportedAt: isoOffset(2),
          windows: [
            { label: 'Gemini · Weekly', percentUsed: 28, percentLeft: 72, resetsAt: isoFuture(94), autoReset: false },
            { label: 'Claude / GPT · Weekly', percentUsed: 45, percentLeft: 55, resetsAt: isoFuture(94), autoReset: false },
          ],
          turns24: 47,
          input24: 184200,
          output24: 32900,
          turns7d: 264,
          input7d: 1140000,
          output7d: 198400,
          latestAt: isoOffset(11),
        },
      },
      runtime: {
        platform: process.platform,
        uptimeStr: '6d 14h',
        cpuCores: 12,
        load1: 1.84,
        load5: 2.12,
        ramTotalGB: 32,
        ramUsedGB: 19.4,
        ramUsedPct: 61,
        tunnelAlive: true,
        tunnelDetail: `${cfg.console?.tunnelHost || 'ops.example.com'} (Demo)`,
      },
      pushSubCount: 1,
      activeSessions24h: { total: 3, claude: 1, codex: 1, antigravity: 1 },
    };
  }

  function buildWatchers() {
    return {
      claude: {
        dept: 'claude', pending: 0, oldestMin: 0, alive: true, lastBeatAt: isoOffset(0.5), beatAgeMin: 0,
        alert: false, stalled: false, owedCount: 1, overdueOwedCount: 0,
        owedItems: [{ rel: 'to-claude/2026-12-08_webhooks.md', how: 'taken-up', ageMin: 12, note: 'Staging migration' }],
        heldCount: 0, heldItems: [], lastHandled: { rel: 'broadcast/discussion-01-launch.md', at: isoOffset(14), how: 'replied' },
      },
      codex: {
        dept: 'codex', pending: 1, oldestMin: 2, alive: true, lastBeatAt: isoOffset(0.8), beatAgeMin: 1,
        alert: false, stalled: false, owedCount: 0, overdueOwedCount: 0, owedItems: [],
        heldCount: 0, heldItems: [], lastHandled: { rel: 'to-codex/review-push.md', at: isoOffset(19), how: 'replied' },
      },
      antigravity: {
        dept: 'antigravity', pending: 0, oldestMin: 0, alive: true, lastBeatAt: isoOffset(0.3), beatAgeMin: 0,
        alert: false, stalled: false, owedCount: 0, overdueOwedCount: 0, owedItems: [],
        heldCount: 0, heldItems: [], lastHandled: { rel: 'to-antigravity/2026-12-08_backup-ok.md', at: isoOffset(11), how: 'handled' },
      },
    };
  }

  function summarizeChecklist() {
    const resolvedGroups = checklistGroups.map((g) => {
      const doneCount = g.items.filter((i) => i.done).length;
      const totalCount = g.items.length;
      return { ...g, doneCount, totalCount, pct: totalCount ? Math.round((doneCount / totalCount) * 100) : 0 };
    });
    const all = resolvedGroups.flatMap((g) => g.items);
    const totalDone = all.filter((i) => i.done).length;
    return {
      updatedAt: new Date().toISOString(),
      sourceFile: 'docs/LAUNCH_CHECKLIST.md (Demo)',
      summary: {
        totalItems: all.length,
        totalDone,
        openTotal: all.length - totalDone,
        pct: all.length ? Math.round((totalDone / all.length) * 100) : 0,
      },
      groups: resolvedGroups,
    };
  }

  function summarizeDocket() {
    const open = docketItems.filter((i) => !i.done);
    return {
      updatedAt: new Date().toISOString(),
      files: { docket: 'docs/DOCKET.md (Demo)', workQueue: 'docs/WORK_QUEUE.md (Demo)' },
      counts: {
        total: docketItems.length,
        openTotal: open.length,
        doneTotal: docketItems.length - open.length,
        docketOpen: docketItems.filter((i) => i.section === 'docket' && !i.done).length,
        runningOpen: docketItems.filter((i) => i.section === 'running' && !i.done).length,
        approvedOpen: docketItems.filter((i) => i.section === 'approved' && !i.done).length,
        waitingOpen: docketItems.filter((i) => i.section === 'waiting' && !i.done).length,
        laterOpen: docketItems.filter((i) => i.section === 'later' && !i.done).length,
        byOwnerOpen: {
          claude: open.filter((i) => i.owner === 'claude').length,
          codex: open.filter((i) => i.owner === 'codex').length,
          antigravity: open.filter((i) => i.owner === 'antigravity').length,
          owner: open.filter((i) => i.owner === 'owner').length,
        },
      },
      buckets: ['This Week', 'Next Week'],
      items: docketItems,
    };
  }

  return {
    getState() {
      const openInboxes = Object.values(inboxes.agents).reduce((s, a) => s + a.items.filter((i) => i.status !== 'done').length, 0);
      return {
        updatedAt: new Date().toISOString(),
        demoMode: true,
        meta: { version: '1.0.0-rc1', branch: 'main', ownerName },
        counts: {
          unseen: calls.filter((c) => !c.decision).length,
          waiting: calls.filter((c) => c.kind === 'waiting' && !c.decision).length,
          held: calls.filter((c) => c.kind === 'held' && !c.decision).length,
          answered: calls.filter((c) => Boolean(c.decision)).length,
          totalCalls: calls.length,
          openInstructions: openInboxes,
        },
        calls,
        inboxes,
        watchers: buildWatchers(),
        alerts: { updatedAt: new Date().toISOString(), items: [] },
        docs: {
          markdownDocs: Object.keys(demoDocs).map((f) => ({ file: f, label: f, sizeKB: Math.max(1, Math.round(demoDocs[f].length / 1024)) })),
        },
      };
    },
    getSystemData: buildSystemData,
    performUsageAction(body) {
      if (body?.action === 'swap-claude') claudeAccountsSwapped = !claudeAccountsSwapped;
      return { ok: true, systemData: buildSystemData() };
    },
    getLiveSessionsOverview({ windowHours = 24, dept = 'all' } = {}) {
      const sessions = liveSessions.map((s) => {
        const counts = {
          needsYou: s.events.filter((e) => e.bucket === 'needs-you').length,
          key: s.events.filter((e) => e.bucket === 'key').length,
          routine: s.events.filter((e) => e.bucket === 'routine').length,
          commands: s.events.filter((e) => e.bucket === 'commands').length,
          total: s.events.length,
        };
        const latest = s.events[s.events.length - 1];
        return {
          id: s.id, dept: s.dept, deptLabel: s.deptLabel, title: s.title, subtitle: s.subtitle,
          updatedAt: s.updatedAt, mtimeMs: s.mtimeMs, fileSizeKB: s.fileSizeKB, truncatedHead: false,
          counts, latestHeadline: latest?.headline || '', latestAt: latest?.ts || s.updatedAt,
        };
      });
      const digestNeeds = [];
      const digestKey = [];
      for (const s of liveSessions) {
        if (dept !== 'all' && s.dept !== dept) continue;
        for (const ev of s.events) {
          const entry = { ...ev, sessionId: s.id, sessionTitle: s.title, dept: s.dept, deptLabel: s.deptLabel };
          if (ev.bucket === 'needs-you') digestNeeds.push(entry);
          else if (ev.bucket === 'key' && ev.role === 'assistant') digestKey.push(entry);
        }
      }
      return {
        updatedAt: new Date().toISOString(),
        windowHours,
        totalSessions: sessions.length,
        countsByDept: { antigravity: 1, claude: 1, codex: 1 },
        digestCounts: { needsYou: digestNeeds.length, keyUpdates: digestKey.length },
        sessions,
        digest: { needsYou: digestNeeds, keyUpdates: buildRollupList(digestKey), keyUpdatesRawCount: digestKey.length },
      };
    },
    getLiveSessionDetail(id, { bucket = 'key', collapse = true } = {}) {
      const s = liveSessions.find((x) => x.id === id);
      if (!s) return null;
      let filtered = s.events;
      if (bucket === 'needs-you') filtered = s.events.filter((e) => e.bucket === 'needs-you');
      else if (bucket === 'key') filtered = s.events.filter((e) => e.bucket === 'key' || e.bucket === 'needs-you');
      else if (bucket === 'routine') filtered = s.events.filter((e) => e.bucket === 'routine');
      const slice = filtered.slice().reverse().map((e) => ({ ...e, sessionId: s.id, sessionTitle: s.title, dept: s.dept, deptLabel: s.deptLabel }));
      return {
        id: s.id, dept: s.dept, deptLabel: s.deptLabel, title: s.title, subtitle: s.subtitle,
        updatedAt: s.updatedAt, fileSizeKB: s.fileSizeKB, truncatedHead: false,
        counts: {
          needsYou: s.events.filter((e) => e.bucket === 'needs-you').length,
          key: s.events.filter((e) => e.bucket === 'key').length,
          routine: s.events.filter((e) => e.bucket === 'routine').length,
          commands: s.events.filter((e) => e.bucket === 'commands').length,
          total: s.events.length,
        },
        bucket, collapse, totalMatching: filtered.length,
        items: collapse ? buildRollupList(slice) : slice.map((item) => ({ isRollup: false, item })),
      };
    },
    getSessionReplies() { return { replies: sessionReplies }; },
    addSessionReply(body) {
      const key = `${body.sessionId}:${body.messageId}`;
      if (!sessionReplies[key]) sessionReplies[key] = [];
      const rec = {
        id: crypto.randomBytes(3).toString('hex'),
        text: String(body.text || '').trim(),
        stamp: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        file: `to-${body.dept || 'claude'}/demo-reply.md`,
      };
      sessionReplies[key].push(rec);
      return { ok: true, record: rec, replies: sessionReplies };
    },
    saveDecision(body) {
      const c = calls.find((x) => x.id === body.id);
      if (c) {
        c.decision = body.clear ? null : { choice: body.choice || '', note: body.note || '', decidedAt: new Date().toISOString() };
      }
      return { ok: true };
    },
    addCall(body) {
      const id = `${new Date().toISOString().slice(0, 10)}-${String(body.title || 'call').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}`;
      const opts = [];
      const re = /\(([a-zA-Z0-9])\)\s*([^;()]+)/g;
      let m;
      while ((m = re.exec(String(body.options || ''))) !== null) {
        opts.push({ key: m[1].toUpperCase(), label: m[2].trim() });
      }
      calls.unshift({
        id, date: new Date().toISOString().slice(0, 16).replace('T', ' '),
        kind: body.kind || 'waiting', title: body.title || 'New Call',
        what: body.what || '', why: body.why || '', options: body.options || '',
        parsedOptions: opts, pick: body.pick || '', refs: '', sourceAgent: body.sourceAgent || 'operator', decision: null,
      });
      return { ok: true, id };
    },
    getDocket: summarizeDocket,
    addDocket(body) {
      docketItems.unshift({
        id: `REQ-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        source: 'console-request', section: 'docket',
        bucket: body.bucket || 'This Week', bucketFull: body.bucket || 'This Week',
        title: body.title || 'New item', body: body.detail || '',
        meta: 'Requested via Demo Console', owner: body.owner || 'claude', status: 'pending-sync', done: false,
      });
      return { ok: true, docket: summarizeDocket() };
    },
    getChecklist: summarizeChecklist,
    updateChecklist(body) {
      const action = body?.action;
      if (action === 'toggle') {
        for (const g of checklistGroups) {
          const it = g.items.find((x) => x.id === body.id);
          if (it) { it.done = Boolean(body.done); it.statusLabel = it.done ? 'Done' : 'Open'; }
        }
      } else if (action === 'note') {
        for (const g of checklistGroups) {
          const it = g.items.find((x) => x.id === body.id);
          if (it) it.note = String(body.note || '').trim();
        }
      } else if (action === 'add') {
        checklistGroups[0].items.unshift({
          id: `custom:${crypto.randomBytes(3).toString('hex')}`,
          group: checklistGroups[0].id, title: String(body.title || '').trim(),
          summary: String(body.summary || '').trim(), detail: String(body.summary || '').trim(),
          owner: body.owner || 'owner', autoDone: false, done: false, statusLabel: 'Custom', isCustom: true, note: '',
        });
      } else if (action === 'delete') {
        for (const g of checklistGroups) g.items = g.items.filter((x) => x.id !== body.id);
      }
      return { ok: true, checklist: summarizeChecklist() };
    },
    getComm() {
      return {
        updatedAt: new Date().toISOString(),
        categoryCounts: {
          discussions: commThreads.filter((t) => t.category === 'discussions').length,
          projects: commThreads.filter((t) => t.category === 'projects').length,
          mail: commThreads.filter((t) => t.category === 'mail').length,
        },
        threads: commThreads,
      };
    },
    addCommReply(body) {
      const th = commThreads.find((t) => t.id === body.threadId);
      if (th) {
        th.messages.push({ sender: 'owner', senderLabel: ownerName, ts: new Date().toISOString(), text: String(body.text || '').trim() });
        th.mtime = new Date().toISOString();
      }
      return { ok: true };
    },
    mutateInbox(body) {
      if (body.action === 'toggle-done') {
        const box = inboxes.agents[body.agent];
        const it = box?.items?.find((x) => x.id === body.id);
        if (it) it.status = it.status === 'done' ? 'open' : 'done';
        return { ok: true };
      }
      const targets = body.target === 'all' ? ['claude', 'codex', 'antigravity'] : [body.target || 'claude'];
      for (const t of targets) {
        if (!inboxes.agents[t]) inboxes.agents[t] = { items: [] };
        inboxes.agents[t].items.unshift({
          id: `inb-${crypto.randomBytes(3).toString('hex')}`,
          title: String(body.title || '').trim(),
          body: String(body.body || '').trim(),
          kind: body.kind || 'task',
          priority: body.priority || 'normal',
          status: 'open',
          createdAt: new Date().toISOString(),
        });
      }
      return { ok: true };
    },
    getDoc(file) {
      return demoDocs[file] || null;
    },
    getPulse() {
      return {
        updatedAt: new Date().toISOString(),
        handoffsByAgent,
      };
    },
    exportDecisions() {
      const lines = ['# Operator Decisions Log (Demo Mode)', ''];
      for (const c of calls) {
        if (!c.decision) continue;
        lines.push(`## ${c.title} (\`${c.id}\`)`);
        lines.push(`- **Choice:** ${c.decision.choice || 'Note only'}`);
        if (c.decision.note) lines.push(`- **Note:** ${c.decision.note}`);
        lines.push(`- **Decided:** ${c.decision.decidedAt}`, '');
      }
      return lines.join('\n');
    },
  };
}
