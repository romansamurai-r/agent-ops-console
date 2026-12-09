import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOME = os.homedir();

export const DEFAULT_CONFIG = {
  console: {
    name: 'Agent Ops Console',
    shortName: 'Ops Console',
    brandMark: 'AO',
    ownerName: 'Operator',
    timezone: 'America/Chicago',
    port: 4173,
    host: '127.0.0.1',
    tunnelHost: 'ops.example.com',
    vapidSubject: 'mailto:ops@example.com',
  },
  agents: [
    { id: 'claude', label: 'Claude', role: 'Code & Architecture' },
    { id: 'codex', label: 'Codex', role: 'Reviews & Assets' },
    { id: 'antigravity', label: 'Antigravity', role: 'Ops & Research' },
  ],
  paths: {
    repoRoot: '',
    commRoot: '',
    docsDir: 'docs',
    callsFile: 'docs/CALLS_PENDING.md',
    docketFile: 'docs/DOCKET.md',
    workQueueFile: 'docs/WORK_QUEUE.md',
    launchChecklistFile: 'docs/LAUNCH_CHECKLIST.md',
    handoffsDir: 'docs/handoffs',
    translationsDir: 'src/locales',
    sourceDir: 'src',
    distDir: 'dist',
    packageJsonPath: 'package.json',
    builds: {
      ios: 'ios/App/App/public',
      android: 'android/app/src/main/assets/public',
      desktop: 'dist-desktop',
    },
    backups: {
      logFile: '',
      launchAgentPlist: '',
      primaryLabel: 'External SSD',
      primaryDirs: [],
      cloudLabel: 'Cloud Backups',
      cloudDir: '',
    },
    drives: [{ label: 'Internal Drive', path: '/' }],
    diskOffenders: [
      { label: '.git History', path: '{repoRoot}/.git' },
      { label: 'node_modules', path: '{repoRoot}/node_modules' },
      { label: 'Claude Session Logs', path: '~/.claude/projects' },
      { label: 'Codex Session Logs', path: '~/.codex/sessions' },
    ],
    sessionFilters: {
      claudeProjectMatch: '',
      codexWorkspaceMatch: '',
      antigravityMatch: '',
    },
  },
  limits: {
    bundleLimitMB: 200,
    lowDiskGB: 60,
    alertsDeadmanMin: 10,
  },
  privacyMode: {
    maskedBrandName: 'Operations Console',
    maskedBrandMark: 'OC',
    redactTerms: [],
    redactPatterns: [
      '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}',
      '\\/(?:Users|home)\\/[^\\s/)\'"<]+[^\\s)\'"<]*',
      '\\/Volumes\\/[^\\s)\'"<]+',
      '(?:\\+?1[-.\\s]?)?\\(?\\d{3}\\)?[-.\\s]?\\d{3}[-.\\s]?\\d{4}',
    ],
  },
};

export function expandPath(rawPath, vars = {}) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  let s = rawPath.trim();
  if (!s) return '';
  for (const [k, v] of Object.entries(vars)) {
    if (v) s = s.replaceAll(`{${k}}`, v);
  }
  if (s === '~') return HOME;
  if (s.startsWith('~/')) return path.join(HOME, s.slice(2));
  return s;
}

export function resolveRepoPath(repoRoot, relOrAbs) {
  if (!relOrAbs) return '';
  const expanded = expandPath(relOrAbs, { repoRoot });
  if (path.isAbsolute(expanded)) return expanded;
  if (!repoRoot) return '';
  return path.resolve(repoRoot, expanded);
}

function deepMerge(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return override !== undefined ? override : base;
  }
  const out = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = deepMerge(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function loadConfig(baseDir = __dirname) {
  const demoMode = process.env.DEMO_MODE === '1' || process.env.DEMO_MODE === 'true';
  const configPath = process.env.OPS_CONFIG
    ? path.resolve(expandPath(process.env.OPS_CONFIG))
    : path.join(baseDir, 'config.json');

  let userConfig = {};
  let configFound = false;
  try {
    if (fs.existsSync(configPath)) {
      userConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      configFound = true;
    }
  } catch (err) {
    console.error(`[config] Failed to parse ${configPath}:`, err.message);
  }

  const merged = deepMerge(DEFAULT_CONFIG, userConfig);

  const repoRoot = expandPath(process.env.OPS_REPO_ROOT || merged.paths.repoRoot);
  const commRoot = expandPath(process.env.OPS_COMM_ROOT || merged.paths.commRoot) || path.join(baseDir, 'data', 'comms');
  const port = Number(process.env.PORT || merged.console.port || 4173);
  const host = process.env.HOST || merged.console.host || '127.0.0.1';

  const vars = { repoRoot, commRoot };
  const resolvedPaths = {
    repoRoot,
    commRoot,
    docsDir: resolveRepoPath(repoRoot, merged.paths.docsDir),
    callsFile: resolveRepoPath(repoRoot, merged.paths.callsFile),
    docketFile: resolveRepoPath(repoRoot, merged.paths.docketFile),
    workQueueFile: resolveRepoPath(repoRoot, merged.paths.workQueueFile),
    launchChecklistFile: resolveRepoPath(repoRoot, merged.paths.launchChecklistFile),
    handoffsDir: resolveRepoPath(repoRoot, merged.paths.handoffsDir),
    translationsDir: resolveRepoPath(repoRoot, merged.paths.translationsDir),
    sourceDir: resolveRepoPath(repoRoot, merged.paths.sourceDir),
    distDir: resolveRepoPath(repoRoot, merged.paths.distDir),
    packageJsonPath: resolveRepoPath(repoRoot, merged.paths.packageJsonPath),
    builds: {
      ios: resolveRepoPath(repoRoot, merged.paths.builds?.ios),
      android: resolveRepoPath(repoRoot, merged.paths.builds?.android),
      desktop: resolveRepoPath(repoRoot, merged.paths.builds?.desktop),
    },
    backups: {
      logFile: expandPath(merged.paths.backups?.logFile, vars),
      launchAgentPlist: expandPath(merged.paths.backups?.launchAgentPlist, vars),
      primaryLabel: merged.paths.backups?.primaryLabel || 'External SSD',
      primaryDirs: (merged.paths.backups?.primaryDirs || []).map((p) => expandPath(p, vars)).filter(Boolean),
      cloudLabel: merged.paths.backups?.cloudLabel || 'Cloud Backups',
      cloudDir: expandPath(merged.paths.backups?.cloudDir, vars),
    },
    drives: (merged.paths.drives || [])
      .map((d) => ({ label: d.label, path: expandPath(d.path, vars) }))
      .filter((d) => d.path),
    diskOffenders: (merged.paths.diskOffenders || [])
      .map((o) => ({ label: o.label, displayPath: o.path, path: expandPath(o.path, vars) }))
      .filter((o) => o.path && !o.path.startsWith('{')),
    sessionFilters: {
      claudeProjectMatch: merged.paths.sessionFilters?.claudeProjectMatch || '',
      codexWorkspaceMatch: merged.paths.sessionFilters?.codexWorkspaceMatch || '',
      antigravityMatch: merged.paths.sessionFilters?.antigravityMatch || '',
    },
  };

  return {
    ...merged,
    console: {
      ...merged.console,
      port,
      host,
    },
    demoMode,
    configFound,
    configPath,
    baseDir,
    dataDir: path.join(baseDir, 'data'),
    resolvedPaths,
  };
}

export function getPublicConfig(cfg) {
  return {
    demoMode: cfg.demoMode,
    configFound: cfg.configFound,
    console: {
      name: cfg.demoMode ? `${cfg.console.name} (Demo)` : cfg.console.name,
      shortName: cfg.console.shortName,
      brandMark: cfg.console.brandMark,
      ownerName: cfg.console.ownerName,
      timezone: cfg.console.timezone,
      tunnelHost: cfg.console.tunnelHost,
    },
    agents: cfg.agents,
    limits: cfg.limits,
    privacyMode: cfg.privacyMode,
  };
}
