import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const HOME = os.homedir();

const CLAUDE_PROJECTS_DIR = path.join(HOME, '.claude', 'projects');
const CLAUDE_CONFIG_FILE = path.join(HOME, '.claude.json');
const CODEX_SESSIONS_DIR = path.join(HOME, '.codex', 'sessions');
const AG_BRAIN_DIR = path.join(HOME, '.gemini', 'antigravity', 'brain');

const HEAVY_TTL_MS = 5 * 60 * 1000;   // 5 minutes for `du` and full file counts
const FAST_TTL_MS = 20 * 1000;        // 20 seconds for git/backups/translations
const AGY_CLI_TTL_MS = 3 * 60 * 1000; // 3 minutes for `agy usage --json`

let fastCache = { ts: 0, data: null };
let heavyCache = { ts: 0, data: null, running: null };
let agyCliCache = { ts: 0, data: null, running: null };

function safeStat(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

function readTextSafe(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}

function readJsonSafe(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, p);
}

async function duKB(targetPath, timeoutMs = 20_000, sameFs = false) {
  if (!targetPath || !fs.existsSync(targetPath)) return null;
  const args = sameFs ? ['-skx', targetPath] : ['-sk', targetPath];
  try {
    const { stdout } = await execFileAsync('du', args, {
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
    });
    const first = String(stdout || '').trim().split(/\s+/)[0];
    return /^\d+$/.test(first) ? Number(first) : null;
  } catch (err) {
    const first = String(err?.stdout || '').trim().split(/\s+/)[0];
    return /^\d+$/.test(first) ? Number(first) : null;
  }
}

function kbToGB(kb) {
  if (kb == null || !Number.isFinite(kb)) return null;
  return Number((kb / (1024 * 1024)).toFixed(2));
}

function formatSizeFromKB(kb) {
  if (kb == null || !Number.isFinite(kb)) return '-';
  if (kb >= 1024 * 1024) return `${(kb / (1024 * 1024)).toFixed(2)} GB`;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${kb} KB`;
}

async function dfInfo(targetPath, lowDiskGB = 60) {
  if (!targetPath || !fs.existsSync(targetPath)) return null;
  try {
    const { stdout } = await execFileAsync('df', ['-k', targetPath], { timeout: 5000 });
    const lines = stdout.trim().split('\n');
    const cols = (lines[1] || '').trim().split(/\s+/);
    const totalKB = Number(cols[1]);
    const availKB = Number(cols[3]);
    if (!Number.isFinite(totalKB) || totalKB <= 0) return null;
    const totalGB = Number((totalKB / (1024 * 1024)).toFixed(1));
    const freeGB = Number((availKB / (1024 * 1024)).toFixed(1));
    const realUsedKB = Math.max(0, totalKB - availKB);
    const usedGB = Number((realUsedKB / (1024 * 1024)).toFixed(1));
    const usedPct = Math.round((realUsedKB / totalKB) * 100);
    return { path: targetPath, totalGB, usedGB, freeGB, usedPct, lowWarning: freeGB < lowDiskGB };
  } catch {
    return null;
  }
}

function inspectBackups(backupCfg = {}) {
  const now = Date.now();
  const STALE_MS = 28 * 3600 * 1000;

  const logRaw = backupCfg.logFile ? (readTextSafe(backupCfg.logFile) || '') : '';
  const logLines = logRaw.split(/\r?\n/).filter(Boolean);
  let lastVerifiedLine = '';
  let lastCommit = '';
  let lastDurationSec = null;
  let lastOkAt = '';

  for (const l of logLines) {
    if (/\bOK\b/i.test(l)) {
      lastVerifiedLine = l;
      const tm = l.match(/^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/);
      if (tm) lastOkAt = tm[1];
      const cm = l.match(/\b([0-9a-f]{7,12})\b/i);
      if (cm) lastCommit = cm[1];
      const dm = l.match(/(\d+)\s*s\s*$/);
      if (dm) lastDurationSec = Number(dm[1]);
    }
  }

  let primaryDir = null;
  for (const cand of backupCfg.primaryDirs || []) {
    if (cand && fs.existsSync(cand)) {
      primaryDir = cand;
      break;
    }
  }

  const ssdDays = [];
  let ssdTotalBytes = 0;
  if (primaryDir) {
    try {
      for (const f of fs.readdirSync(primaryDir).sort()) {
        if (f.startsWith('.')) continue;
        const st = safeStat(path.join(primaryDir, f));
        if (!st) continue;
        const dm = f.match(/(202\d-\d{2}-\d{2})/);
        ssdTotalBytes += st.size;
        ssdDays.push({
          date: dm ? dm[1] : f,
          file: f,
          sizeGB: Number((st.size / (1024 ** 3)).toFixed(2)),
          mtime: st.mtime.toISOString(),
          mtimeMs: st.mtimeMs,
        });
      }
    } catch {
      // ignore
    }
  }
  ssdDays.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const ssdLatest = ssdDays[0] || null;
  const ssdAgeHours = ssdLatest ? Number(((now - ssdLatest.mtimeMs) / 3600000).toFixed(1)) : null;

  const cloudDir = backupCfg.cloudDir || '';
  const icloudDays = [];
  let icloudTotalBytes = 0;
  const icloudExists = Boolean(cloudDir && fs.existsSync(cloudDir));
  if (icloudExists) {
    try {
      for (const name of fs.readdirSync(cloudDir).sort()) {
        if (name.startsWith('.')) continue;
        const full = path.join(cloudDir, name);
        const st = safeStat(full);
        if (!st) continue;
        let parts = 1;
        let dirBytes = st.size;
        let newestMs = st.mtimeMs;
        if (st.isDirectory()) {
          parts = 0;
          dirBytes = 0;
          try {
            for (const sub of fs.readdirSync(full)) {
              if (sub.startsWith('.')) continue;
              const sst = safeStat(path.join(full, sub));
              if (sst && sst.isFile()) {
                parts++;
                dirBytes += sst.size;
                if (sst.mtimeMs > newestMs) newestMs = sst.mtimeMs;
              }
            }
          } catch {
            // ignore
          }
        }
        icloudTotalBytes += dirBytes;
        icloudDays.push({
          date: name,
          parts,
          sizeGB: Number((dirBytes / (1024 ** 3)).toFixed(2)),
          mtime: new Date(newestMs).toISOString(),
          mtimeMs: newestMs,
        });
      }
    } catch {
      // ignore
    }
  }
  icloudDays.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const icloudLatest = icloudDays[0] || null;
  const icloudAgeHours = icloudLatest ? Number(((now - icloudLatest.mtimeMs) / 3600000).toFixed(1)) : null;

  const plistConfigured = Boolean(backupCfg.launchAgentPlist && fs.existsSync(backupCfg.launchAgentPlist));

  return {
    scheduledDaily: plistConfigured ? 'Scheduled daily' : 'Manual / Not installed',
    lastOkAt,
    lastCommit,
    lastDurationSec,
    lastVerifiedLine,
    ssd: {
      mounted: Boolean(primaryDir),
      driveLabel: backupCfg.primaryLabel || 'External SSD',
      daysCount: ssdDays.length,
      totalGB: Number((ssdTotalBytes / (1024 ** 3)).toFixed(1)),
      latestDate: ssdLatest?.date || null,
      latestAt: ssdLatest?.mtime || null,
      ageHours: ssdAgeHours,
      stale: !ssdLatest || (now - ssdLatest.mtimeMs) > STALE_MS,
      days: ssdDays.slice(0, 14),
    },
    icloud: {
      available: icloudExists,
      label: backupCfg.cloudLabel || 'Cloud Backups',
      daysCount: icloudDays.length,
      totalGB: Number((icloudTotalBytes / (1024 ** 3)).toFixed(1)),
      latestDate: icloudLatest?.date || null,
      latestAt: icloudLatest?.mtime || null,
      latestParts: icloudLatest?.parts || 0,
      ageHours: icloudAgeHours,
      stale: !icloudLatest || (now - icloudLatest.mtimeMs) > STALE_MS,
      days: icloudDays.slice(0, 14),
    },
  };
}

function inspectTranslations(tablesDir) {
  const langNames = {
    en: 'English',
    ja: 'Japanese',
    ko: 'Korean',
    'pt-BR': 'Brazilian Portuguese',
    fr: 'French',
    'zh-CN': 'Simplified Chinese',
    es: 'Spanish',
    de: 'German',
    it: 'Italian',
  };
  const items = [];
  let maxLines = 0;

  if (tablesDir && fs.existsSync(tablesDir)) {
    try {
      for (const f of fs.readdirSync(tablesDir).sort()) {
        if (!f.endsWith('.json')) continue;
        const code = f.replace(/\.json$/i, '');
        const full = path.join(tablesDir, f);
        const st = safeStat(full);
        const raw = readTextSafe(full);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          const count = parsed && typeof parsed === 'object'
            ? (parsed.strings && typeof parsed.strings === 'object'
                ? Object.keys(parsed.strings).length
                : Object.keys(parsed).length)
            : 0;
          if (count > maxLines) maxLines = count;
          items.push({
            code,
            name: langNames[code] || code,
            lines: count,
            sizeKB: st ? Math.round(st.size / 1024) : 0,
            updatedAt: st ? st.mtime.toISOString() : '',
          });
        } catch {
          // skip malformed json
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    totalTargetLines: maxLines,
    languages: items.map((it) => ({
      ...it,
      pct: maxLines > 0 ? Math.min(100, Number(((it.lines / maxLines) * 100).toFixed(1))) : 0,
      remaining: Math.max(0, maxLines - it.lines),
    })),
  };
}

function inspectTargetBuild(publicDir, headCommitMs, pkgMtimeMs) {
  if (!publicDir || !fs.existsSync(publicDir)) {
    return { configured: false, mode: null, storeReady: false, builtAt: null, inSync: false, behindMin: 0 };
  }
  const infoPath = path.join(publicDir, 'build-info.json');
  const idxPath = path.join(publicDir, 'index.html');
  const infoStat = safeStat(infoPath);
  const idxStat = safeStat(idxPath);
  let info = null;
  if (infoStat) {
    try {
      info = JSON.parse(readTextSafe(infoPath) || 'null');
    } catch {
      info = null;
    }
  }
  const dirStat = safeStat(publicDir);
  const builtAt = info?.builtAt || (idxStat ? idxStat.mtime.toISOString() : (dirStat ? dirStat.mtime.toISOString() : null));
  const builtMs = builtAt ? (Date.parse(builtAt) || 0) : 0;
  const latestMainMs = Math.max(headCommitMs || 0, pkgMtimeMs || 0);
  const behindMin = builtMs && latestMainMs > builtMs + 90_000
    ? Math.round((latestMainMs - builtMs) / 60000)
    : 0;
  return {
    configured: Boolean(builtAt),
    mode: info?.mode || (builtAt ? 'built' : null),
    storeReady: Boolean(info?.storeReady),
    builtAt,
    inSync: Boolean(builtMs && behindMin === 0),
    behindMin,
  };
}

function inspectBuilds(pathsCfg, headCommitMs) {
  let mainVersion = null;
  const pkgPath = pathsCfg.packageJsonPath;
  const pkgStat = pkgPath ? safeStat(pkgPath) : null;
  if (pkgPath) {
    try {
      const pkg = JSON.parse(readTextSafe(pkgPath) || '{}');
      if (pkg.version) mainVersion = String(pkg.version);
    } catch {
      // ignore
    }
  }
  const pkgMtimeMs = pkgStat ? pkgStat.mtimeMs : 0;

  return {
    mainVersion,
    ios: inspectTargetBuild(pathsCfg.builds?.ios, headCommitMs, pkgMtimeMs),
    android: inspectTargetBuild(pathsCfg.builds?.android, headCommitMs, pkgMtimeMs),
    desktop: inspectTargetBuild(pathsCfg.builds?.desktop, headCommitMs, pkgMtimeMs),
  };
}

async function inspectGitFast(repoRoot) {
  if (!repoRoot || !fs.existsSync(path.join(repoRoot, '.git'))) {
    return {
      configured: false,
      branch: 'main',
      headHash: '',
      headDate: '',
      headCommitMs: 0,
      trackedFiles: 0,
      branchCount: 0,
      worktreeCount: 0,
      dirtyFiles: 0,
      velocity: { commits24h: 0, commits7d: 0, totalCommits: 0, firstCommitDate: '', projectDays: 0 },
      remoteSync: { ahead: 0, behind: 0, inSync: true, remoteHash: '', remoteDate: '', remoteMsg: '' },
    };
  }

  const runGit = async (args) => {
    try {
      const { stdout } = await execFileAsync('git', ['-C', repoRoot, ...args], {
        timeout: 8000,
        maxBuffer: 32 * 1024 * 1024,
      });
      return stdout.trim();
    } catch {
      return '';
    }
  };

  const [branch, trackedRaw, branchesRaw, wtRaw, syncRaw, lastPushRaw, headLogRaw, dirtyRaw, c24Raw, c7dRaw, cTotalRaw, firstRaw] = await Promise.all([
    runGit(['rev-parse', '--abbrev-ref', 'HEAD']),
    runGit(['ls-files']),
    runGit(['branch', '--list']),
    runGit(['worktree', 'list', '--porcelain']),
    runGit(['rev-list', '--left-right', '--count', 'HEAD...origin/main']),
    runGit(['log', '-n', '1', '--format=%h|%ci|%s', 'origin/main']),
    runGit(['log', '-n', '1', '--format=%h|%ct|%ci']),
    runGit(['status', '--porcelain', '--untracked-files=no']),
    runGit(['rev-list', '--count', '--since=24 hours ago', 'HEAD']),
    runGit(['rev-list', '--count', '--since=7 days ago', 'HEAD']),
    runGit(['rev-list', '--count', 'HEAD']),
    runGit(['log', '--max-parents=0', '--format=%cs']),
  ]);

  const trackedFiles = trackedRaw ? trackedRaw.split('\n').filter(Boolean).length : 0;
  const branchCount = branchesRaw ? branchesRaw.split('\n').filter(Boolean).length : 0;
  const worktreeCount = wtRaw ? (wtRaw.match(/^worktree /gm) || []).length : 0;
  const dirtyFiles = dirtyRaw ? dirtyRaw.split('\n').filter(Boolean).length : 0;

  let ahead = 0;
  let behind = 0;
  if (syncRaw) {
    const [a, b] = syncRaw.split(/\s+/).map(Number);
    if (Number.isFinite(a)) ahead = a;
    if (Number.isFinite(b)) behind = b;
  }

  const [remoteHash = '', remoteDate = '', remoteMsg = ''] = lastPushRaw ? lastPushRaw.split('|') : [];
  const [headHash = '', headEpoch = '0', headDate = ''] = headLogRaw ? headLogRaw.split('|') : [];
  const firstCommitDate = firstRaw ? firstRaw.split('\n').filter(Boolean).sort()[0] : '';
  const startMs = firstCommitDate ? Date.parse(firstCommitDate) : NaN;
  const projectDays = Number.isFinite(startMs) ? Math.max(1, Math.floor((Date.now() - startMs) / 86400000) + 1) : 1;

  return {
    configured: true,
    branch: branch || 'main',
    headHash,
    headDate: headDate.slice(0, 16),
    headCommitMs: Number(headEpoch) * 1000 || 0,
    trackedFiles,
    branchCount,
    worktreeCount,
    dirtyFiles,
    velocity: {
      commits24h: Number(c24Raw) || 0,
      commits7d: Number(c7dRaw) || 0,
      totalCommits: Number(cTotalRaw) || 0,
      firstCommitDate,
      projectDays,
    },
    remoteSync: {
      ahead,
      behind,
      inSync: ahead === 0 && behind === 0,
      remoteHash,
      remoteDate: remoteDate.slice(0, 16),
      remoteMsg,
    },
  };
}

function inspectBundleFootprint(distDir, limitMB = 200) {
  if (!distDir || !fs.existsSync(distDir)) {
    return { exists: false, totalMB: 0, jsCssMB: 0, audioVideoMB: 0, models3dMB: 0, imagesMB: 0, otherMB: 0, fileCount: 0, limitMB, pctOfLimit: 0 };
  }
  const buckets = { jsCss: 0, audioVideo: 0, models3d: 0, images: 0, other: 0 };
  let totalBytes = 0;
  let fileCount = 0;
  const stack = [distDir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        stack.push(full);
      } else {
        const st = safeStat(full);
        if (!st) continue;
        fileCount++;
        totalBytes += st.size;
        const ext = path.extname(e.name).toLowerCase();
        if (['.js', '.mjs', '.css', '.html', '.json', '.woff', '.woff2', '.ttf', '.map'].includes(ext)) buckets.jsCss += st.size;
        else if (['.mp3', '.aac', '.m4a', '.wav', '.mp4', '.webm', '.ogg'].includes(ext)) buckets.audioVideo += st.size;
        else if (['.glb', '.gltf', '.bin'].includes(ext)) buckets.models3d += st.size;
        else if (['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif', '.ico'].includes(ext)) buckets.images += st.size;
        else buckets.other += st.size;
      }
    }
  }
  const toMB = (b) => Number((b / (1024 * 1024)).toFixed(1));
  const totalMB = toMB(totalBytes);
  return {
    exists: true,
    totalMB,
    jsCssMB: toMB(buckets.jsCss),
    audioVideoMB: toMB(buckets.audioVideo),
    models3dMB: toMB(buckets.models3d),
    imagesMB: toMB(buckets.images),
    otherMB: toMB(buckets.other),
    fileCount,
    limitMB,
    pctOfLimit: Math.min(100, Math.round((totalMB / Math.max(1, limitMB)) * 100)),
  };
}

function countCodeLines(srcDir) {
  if (!srcDir || !fs.existsSync(srcDir)) return { files: 0, lines: 0 };
  let files = 0;
  let lines = 0;
  const stack = [srcDir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isSymbolicLink() || e.name === 'node_modules' || e.name === '.git') continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        stack.push(full);
      } else if (/\.(js|mjs|ts|tsx|jsx|css|py|go|rs|swift)$/i.test(e.name)) {
        files++;
        try {
          const txt = fs.readFileSync(full, 'utf8');
          if (txt) lines += txt.split('\n').length;
        } catch {
          // ignore
        }
      }
    }
  }
  return { files, lines };
}

async function inspectHostRuntime(dataDir, tunnelHost) {
  const uptimeSec = Math.floor(os.uptime());
  const days = Math.floor(uptimeSec / 86400);
  const hrs = Math.floor((uptimeSec % 86400) / 3600);
  const mins = Math.floor((uptimeSec % 3600) / 60);
  const uptimeStr = days > 0 ? `${days}d ${hrs}h` : (hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`);

  const cpuCores = os.cpus()?.length || 1;
  const [load1, load5] = os.loadavg();
  const ramTotalGB = Number((os.totalmem() / (1024 ** 3)).toFixed(1));
  let ramUsedGB = Number(((os.totalmem() - os.freemem()) / (1024 ** 3)).toFixed(1));

  // Accurate macOS active + wired + compressed memory via vm_stat
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync('/usr/bin/vm_stat', [], { timeout: 3000 });
      const pageMatch = stdout.match(/page size of (\d+) bytes/i);
      const pageSize = pageMatch ? Number(pageMatch[1]) : 16384;
      const getPages = (label) => {
        const m = stdout.match(new RegExp(`${label}:\\s+(\\d+)\\.`, 'i'));
        return m ? Number(m[1]) : 0;
      };
      const usedBytes = (getPages('Pages active') + getPages('Pages wired down') + getPages('Pages occupied by compressor')) * pageSize;
      if (usedBytes > 0) {
        ramUsedGB = Number(Math.min(ramTotalGB, usedBytes / (1024 ** 3)).toFixed(1));
      }
    } catch {
      // keep os.freemem fallback
    }
  }
  const ramUsedPct = Math.min(100, Math.round((ramUsedGB / Math.max(1, ramTotalGB)) * 100));

  let tunnelAlive = false;
  let tunnelDetail = 'Local only';
  try {
    const { stdout } = await execFileAsync('pgrep', ['-f', 'cloudflared'], { timeout: 2500 });
    if (stdout.trim()) {
      tunnelAlive = true;
      tunnelDetail = tunnelHost ? `${tunnelHost} online` : 'Cloudflare Tunnel online';
    }
  } catch {
    const logPath = dataDir ? path.join(dataDir, 'logs', 'tunnel.err.log') : '';
    const logTxt = logPath ? readTextSafe(logPath) : '';
    if (logTxt && /Registered tunnel connection/i.test(logTxt)) {
      tunnelAlive = true;
      tunnelDetail = 'Tunnel registered';
    }
  }

  return {
    platform: process.platform,
    uptimeStr,
    cpuCores,
    load1: Number(load1.toFixed(2)),
    load5: Number(load5.toFixed(2)),
    ramTotalGB,
    ramUsedGB,
    ramUsedPct,
    tunnelAlive,
    tunnelDetail,
  };
}

function countFilesFast(dirPath, { excludeNames = new Set(['.git', 'node_modules', '.claude']) } = {}) {
  if (!dirPath || !fs.existsSync(dirPath)) return 0;
  let count = 0;
  const stack = [dirPath];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (excludeNames.has(e.name) || e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(path.join(cur, e.name));
      else count++;
    }
  }
  return count;
}

async function duTopLevelExcluding(dirPath, excludeNames = new Set()) {
  if (!dirPath || !fs.existsSync(dirPath)) return null;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return null;
  }
  const targets = entries
    .filter((e) => !excludeNames.has(e.name) && !e.isSymbolicLink())
    .map((e) => path.join(dirPath, e.name));
  if (!targets.length) return 0;
  try {
    const { stdout } = await execFileAsync('du', ['-skx', ...targets], {
      timeout: 25_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    let sum = 0;
    for (const line of String(stdout || '').trim().split('\n')) {
      const first = line.trim().split(/\s+/)[0];
      if (/^\d+$/.test(first)) sum += Number(first);
    }
    return sum;
  } catch (err) {
    let sum = 0;
    for (const line of String(err?.stdout || '').trim().split('\n')) {
      const first = line.trim().split(/\s+/)[0];
      if (/^\d+$/.test(first)) sum += Number(first);
    }
    return sum > 0 ? sum : null;
  }
}

async function computeHeavyMetrics(cfg) {
  const rp = cfg.resolvedPaths;
  const repoRoot = rp.repoRoot;
  const [repoKB, srcKB, gitKB, worktreesKB] = await Promise.all([
    duTopLevelExcluding(repoRoot, new Set(['.claude'])),
    duKB(rp.sourceDir, 20_000, true),
    duKB(repoRoot ? path.join(repoRoot, '.git') : '', 20_000, true),
    duTopLevelExcluding(repoRoot ? path.join(repoRoot, '.claude', 'worktrees') : ''),
  ]);

  const offenderResults = await Promise.all(
    (rp.diskOffenders || []).map(async (o) => {
      const kb = await duKB(o.path, 20_000, true);
      return { label: o.label, path: o.displayPath || o.path, kb };
    })
  );

  const srcFileCount = countFilesFast(rp.sourceDir);
  const repoFileCount = countFilesFast(repoRoot);
  const codeStats = countCodeLines(rp.sourceDir);
  const bundle = inspectBundleFootprint(rp.distDir, cfg.limits?.bundleLimitMB || 200);

  const offenders = offenderResults
    .filter((o) => o.kb !== null && o.kb > 0)
    .sort((a, b) => b.kb - a.kb)
    .map((o) => ({
      ...o,
      sizeGB: kbToGB(o.kb),
      sizeLabel: formatSizeFromKB(o.kb),
    }));

  return {
    measuring: false,
    measuredAt: new Date().toISOString(),
    repoSizeKB: repoKB,
    repoSizeLabel: formatSizeFromKB(repoKB),
    srcSizeKB: srcKB,
    srcSizeLabel: formatSizeFromKB(srcKB),
    gitSizeKB: gitKB,
    gitSizeLabel: formatSizeFromKB(gitKB),
    worktreesSizeKB: worktreesKB,
    worktreesSizeLabel: formatSizeFromKB(worktreesKB),
    srcFileCount,
    repoFileCount,
    codeStats,
    bundle,
    offenders,
  };
}

function triggerHeavyRefresh(cfg) {
  if (heavyCache.running) return heavyCache.running;
  heavyCache.running = computeHeavyMetrics(cfg)
    .then((data) => {
      heavyCache = { ts: Date.now(), data, running: null };
      fastCache.ts = 0;
      return data;
    })
    .catch(() => {
      heavyCache.running = null;
      return heavyCache.data;
    });
  return heavyCache.running;
}

export function warmSystemData(cfg) {
  if (cfg.demoMode) return;
  triggerHeavyRefresh(cfg);
  triggerAgyCliUsageRefresh();
}

function readTailUtf8(filePath, maxBytes) {
  const st = safeStat(filePath);
  if (!st || st.size <= 0) return '';
  const len = Math.min(st.size, maxBytes);
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, st.size - len);
    return buf.subarray(0, n).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

export function projectAutoResets(windows, nowMs = Date.now()) {
  if (!Array.isArray(windows)) return [];
  const MIN_VALID_MS = Date.parse('2024-01-01T00:00:00Z');
  return windows.map((w) => {
    const resetMs = w.resetsAt ? Date.parse(w.resetsAt) : NaN;
    if (Number.isFinite(resetMs) && resetMs < MIN_VALID_MS) {
      return { ...w, resetsAt: null, autoReset: false };
    }
    if (Number.isFinite(resetMs) && nowMs >= resetMs) {
      const lbl = String(w.label || '').toLowerCase();
      const periodMs = /5\s*h|hour|session/i.test(lbl) ? 5 * 3600 * 1000 : 7 * 24 * 3600 * 1000;
      let nextResetMs = resetMs;
      let steps = 0;
      while (nextResetMs <= nowMs && steps < 52) {
        nextResetMs += periodMs;
        steps++;
      }
      return {
        ...w,
        percentUsed: 0,
        autoReset: true,
        autoResetFrom: w.resetsAt,
        lastRecordedPercentUsed: Number(w.percentUsed ?? 0),
        resetsAt: new Date(nextResetMs).toISOString(),
      };
    }
    return { ...w, autoReset: false };
  });
}

function readActiveClaudeAccount() {
  const cfg = readJsonSafe(CLAUDE_CONFIG_FILE, null);
  const acc = cfg?.oauthAccount;
  if (!acc || typeof acc !== 'object') return null;
  const email = acc.emailAddress ? String(acc.emailAddress).trim() : null;
  const accountUuid = acc.accountUuid ? String(acc.accountUuid).trim() : (email || null);
  if (!accountUuid && !email) return null;
  return {
    accountUuid,
    email,
    displayName: acc.displayName ? String(acc.displayName).trim() : null,
    tier: acc.organizationRateLimitTier || acc.userRateLimitTier || acc.seatTier || null,
  };
}

function inspectLatestClaudeTranscriptUsage(projectMatch = '') {
  if (!fs.existsSync(CLAUDE_PROJECTS_DIR)) return null;
  const candidates = [];
  const filterRe = projectMatch ? new RegExp(projectMatch, 'i') : null;
  try {
    for (const dirName of fs.readdirSync(CLAUDE_PROJECTS_DIR)) {
      if (filterRe && !filterRe.test(dirName)) continue;
      const fullDir = path.join(CLAUDE_PROJECTS_DIR, dirName);
      const dst = safeStat(fullDir);
      if (!dst || !dst.isDirectory()) continue;
      for (const f of fs.readdirSync(fullDir)) {
        if (!f.endsWith('.jsonl')) continue;
        const full = path.join(fullDir, f);
        const st = safeStat(full);
        if (st && st.size > 500) candidates.push({ full, mtimeMs: st.mtimeMs });
      }
    }
  } catch {
    return null;
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);

  let latest = null;
  for (const c of candidates.slice(0, 10)) {
    const tail = readTailUtf8(c.full, 8 * 1024 * 1024);
    const lines = tail.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      if (!l || l.length > 40_000) continue;
      if (!l.includes('percentUsed') || !l.includes('resetsAt') || !l.includes('tool_result')) continue;
      try {
        const obj = JSON.parse(l);
        let tsStr = obj.timestamp || null;
        if (!tsStr) {
          for (let j = Math.max(0, i - 3); j <= Math.min(lines.length - 1, i + 2); j++) {
            if (j === i || !lines[j] || lines[j].length > 40_000) continue;
            const m = lines[j].match(/"timestamp"\s*:\s*"([^"]+)"/);
            if (m) { tsStr = m[1]; break; }
          }
        }
        const tsMs = tsStr ? (Date.parse(tsStr) || 0) : 0;
        if (!tsMs) continue;
        if (latest && tsMs <= latest.reportedAtMs) continue;
        const blocks = obj.message?.content;
        if (!Array.isArray(blocks)) continue;
        for (const blk of blocks) {
          const inner = Array.isArray(blk?.content) ? blk.content.map((x) => x?.text || '').join('') : String(blk?.content || '');
          if (!inner.includes('percentUsed') || !inner.includes('windows')) continue;
          const parsed = JSON.parse(inner);
          const plan = parsed?.plan;
          if (!plan || !Array.isArray(plan.windows) || !plan.windows.length) continue;
          latest = {
            available: true,
            plan: plan.plan || 'Pro',
            reportedAt: tsStr,
            reportedAtMs: tsMs,
            windows: plan.windows.map((w) => ({
              label: w.label || 'Window',
              percentUsed: Number(w.percentUsed ?? 0),
              resetsAt: w.resetsAt || null,
            })),
            extraUsage: plan.extraUsage || null,
          };
          break;
        }
        if (latest && latest.reportedAtMs === tsMs) break;
      } catch {
        // skip
      }
    }
  }
  return latest;
}

function loadUsageAccountsStore(dataDir) {
  const empty = {
    schemaVersion: 1,
    lastActiveUuid: null,
    lastSwitchAtMs: 0,
    accounts: {
      primary: { slot: 'primary', label: 'Primary', accountUuid: null, email: null, plan: 'Pro', reportedAt: null, reportedAtMs: 0, windows: [], extraUsage: null },
      secondary: { slot: 'secondary', label: 'Secondary', accountUuid: null, email: null, plan: 'Pro', reportedAt: null, reportedAtMs: 0, windows: [], extraUsage: null },
    },
  };
  if (!dataDir) return empty;
  const file = path.join(dataDir, 'llm-usage-accounts.json');
  const raw = readJsonSafe(file, null);
  if (!raw || !raw.accounts) return empty;
  return {
    schemaVersion: 1,
    lastActiveUuid: raw.lastActiveUuid || null,
    lastSwitchAtMs: Number(raw.lastSwitchAtMs || 0),
    accounts: {
      primary: { ...empty.accounts.primary, ...(raw.accounts.primary || {}), slot: 'primary', label: 'Primary' },
      secondary: { ...empty.accounts.secondary, ...(raw.accounts.secondary || {}), slot: 'secondary', label: 'Secondary' },
    },
  };
}

function saveUsageAccountsStore(dataDir, store) {
  if (!dataDir) return;
  writeJsonAtomic(path.join(dataDir, 'llm-usage-accounts.json'), store);
}

function inspectClaudeUsage(dataDir, projectMatch = '') {
  const nowMs = Date.now();
  const active = readActiveClaudeAccount();
  const latest = inspectLatestClaudeTranscriptUsage(projectMatch);
  const store = loadUsageAccountsStore(dataDir);
  let dirty = false;

  let activeSlotKey = null;
  if (active?.accountUuid) {
    const p = store.accounts.primary;
    const s = store.accounts.secondary;
    if (p.accountUuid === active.accountUuid || (active.email && p.email === active.email)) {
      activeSlotKey = 'primary';
    } else if (s.accountUuid === active.accountUuid || (active.email && s.email === active.email)) {
      activeSlotKey = 'secondary';
    } else if (!p.accountUuid) {
      activeSlotKey = 'primary';
      p.accountUuid = active.accountUuid;
      p.email = active.email;
      dirty = true;
    } else {
      activeSlotKey = 'secondary';
      s.accountUuid = active.accountUuid;
      s.email = active.email;
      dirty = true;
    }

    if (store.lastActiveUuid !== active.accountUuid) {
      const wasPreviouslyBound = Boolean(store.lastActiveUuid);
      store.lastActiveUuid = active.accountUuid;
      if (wasPreviouslyBound) store.lastSwitchAtMs = nowMs;
      dirty = true;
    }
    if (active.email && store.accounts[activeSlotKey].email !== active.email) {
      store.accounts[activeSlotKey].email = active.email;
      dirty = true;
    }
  } else if (store.accounts.primary.accountUuid) {
    activeSlotKey = 'primary';
  }

  if (latest && activeSlotKey) {
    const target = store.accounts[activeSlotKey];
    const otherKey = activeSlotKey === 'primary' ? 'secondary' : 'primary';
    const other = store.accounts[otherKey];
    const isFreshForTarget =
      latest.reportedAtMs > (target.reportedAtMs || 0) &&
      latest.reportedAtMs !== (other.reportedAtMs || 0) &&
      (!store.lastSwitchAtMs || latest.reportedAtMs >= store.lastSwitchAtMs - 60_000 || (!target.reportedAtMs && !other.reportedAtMs));

    if (isFreshForTarget) {
      target.plan = latest.plan || target.plan || 'Pro';
      target.reportedAt = latest.reportedAt;
      target.reportedAtMs = latest.reportedAtMs;
      target.windows = latest.windows;
      target.extraUsage = latest.extraUsage || null;
      dirty = true;
    }
  }

  if (dirty) saveUsageAccountsStore(dataDir, store);

  const buildAccountView = (slotKey) => {
    const raw = store.accounts[slotKey];
    const projectedWindows = projectAutoResets(raw.windows || [], nowMs);
    const anyAutoReset = projectedWindows.some((w) => w.autoReset);
    const hasData = projectedWindows.length > 0;
    const isActive = activeSlotKey === slotKey;
    return {
      slot: slotKey,
      label: raw.label || (slotKey === 'primary' ? 'Primary' : 'Secondary'),
      email: raw.email || '',
      signedIn: isActive,
      available: hasData,
      plan: raw.plan ? `Claude ${raw.plan}` : 'Claude',
      reportedAt: raw.reportedAt || null,
      reportedAtMs: raw.reportedAtMs || 0,
      autoReset: anyAutoReset,
      windows: projectedWindows,
      extraUsage: raw.extraUsage || null,
    };
  };

  const primaryView = buildAccountView('primary');
  const secondaryView = buildAccountView('secondary');
  const activeView = activeSlotKey === 'secondary' ? secondaryView : primaryView;

  return {
    available: primaryView.available || secondaryView.available,
    activeSlot: activeSlotKey || 'primary',
    plan: activeView.plan,
    reportedAt: activeView.reportedAt,
    reportedAtMs: activeView.reportedAtMs,
    windows: activeView.windows,
    extraUsage: activeView.extraUsage,
    accounts: { primary: primaryView, secondary: secondaryView },
  };
}

export function performLlmUsageAction({ dataDir, body }) {
  const action = String(body?.action || '').trim();
  if (action === 'swap-claude') {
    const store = loadUsageAccountsStore(dataDir);
    const oldP = store.accounts.primary;
    const oldS = store.accounts.secondary;
    store.accounts.primary = { ...oldS, slot: 'primary', label: 'Primary' };
    store.accounts.secondary = { ...oldP, slot: 'secondary', label: 'Secondary' };
    saveUsageAccountsStore(dataDir, store);
    fastCache.ts = 0;
    return { ok: true, action };
  }
  if (action === 'refresh-usage') {
    fastCache.ts = 0;
    agyCliCache.ts = 0;
    return { ok: true, action };
  }
  throw new Error(`Unknown usage action: ${action}`);
}

function inspectCodexUsage() {
  if (!fs.existsSync(CODEX_SESSIONS_DIR)) return { available: false };
  const files = [];
  const walk = (dir, depth = 0) => {
    if (depth > 4) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.name.endsWith('.jsonl')) {
        const st = safeStat(full);
        if (st && st.size > 400) files.push({ full, mtimeMs: st.mtimeMs });
      }
    }
  };
  walk(CODEX_SESSIONS_DIR);
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);

  let latest = null;
  for (const f of files.slice(0, 12)) {
    const tail = readTailUtf8(f.full, 2 * 1024 * 1024);
    const lines = tail.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      if (!l || l.length > 40_000 || !l.includes('"token_count"') || !l.includes('rate_limits')) continue;
      try {
        const obj = JSON.parse(l);
        const rl = obj?.payload?.rate_limits;
        if (!rl || (!rl.primary && !rl.secondary)) continue;
        const tsMs = Date.parse(obj.timestamp || '') || f.mtimeMs;
        if (latest && tsMs <= latest.reportedAtMs) continue;
        const windows = [];
        for (const [slotName, w] of [['primary', rl.primary], ['secondary', rl.secondary]]) {
          if (!w || w.used_percent == null) continue;
          const mins = Number(w.window_minutes || 0);
          const label = mins >= 10000 ? 'Weekly (7d)' : (mins >= 240 ? `${Math.round(mins / 60)}h window` : slotName);
          windows.push({
            label,
            percentUsed: Number(w.used_percent),
            resetsAt: w.resets_at ? new Date(Number(w.resets_at) * 1000).toISOString() : null,
          });
        }
        if (!windows.length) continue;
        latest = {
          available: true,
          plan: rl.plan_type ? `Codex ${rl.plan_type[0].toUpperCase()}${rl.plan_type.slice(1)}` : 'Codex',
          reportedAt: obj.timestamp || new Date(f.mtimeMs).toISOString(),
          reportedAtMs: tsMs,
          windows: projectAutoResets(windows),
        };
        break;
      } catch {
        // skip
      }
    }
  }
  return latest || { available: false };
}

function findAgyBinary() {
  const candidates = [
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy',
    path.join(HOME, '.local', 'bin', 'agy'),
    path.join(HOME, '.antigravity', 'bin', 'agy'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function extractResetFromNode(node) {
  let resetsAt = null;
  let resetsIn = null;
  if (!node || typeof node !== 'object') return { resetsAt, resetsIn };

  const normalizeVal = (val) => {
    if (val == null || val === '') return;
    if (typeof val === 'number' && Number.isFinite(val)) {
      if (val > 1e12) resetsAt = new Date(val).toISOString();
      else if (val > 1e9) resetsAt = new Date(val * 1000).toISOString();
      else if (val > 0 && val < 30 * 86400) resetsAt = new Date(Date.now() + val * 1000).toISOString();
      return;
    }
    if (typeof val === 'object' && val.seconds != null) {
      const secs = Number(val.seconds);
      if (Number.isFinite(secs) && secs > 1e9) resetsAt = new Date(secs * 1000).toISOString();
      return;
    }
    if (typeof val === 'string') {
      const s = val.trim();
      if (!s) return;
      if (/^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s))) {
        const parsedMs = Date.parse(s);
        if (parsedMs >= Date.parse('2024-01-01T00:00:00Z')) resetsAt = new Date(parsedMs).toISOString();
        return;
      }
      if (/^\d+(\.\d+)?s$/.test(s)) {
        const secs = parseFloat(s);
        if (Number.isFinite(secs) && secs > 0) resetsAt = new Date(Date.now() + secs * 1000).toISOString();
        return;
      }
      if (/\d+\s*[dhm]/i.test(s)) {
        resetsIn = s.replace(/^resets?\s+in\s+/i, '').trim();
        let addMs = 0;
        for (const m of resetsIn.matchAll(/(\d+)\s*([dhm])/gi)) {
          const n = Number(m[1]);
          const u = m[2].toLowerCase();
          if (u === 'd') addMs += n * 86400 * 1000;
          else if (u === 'h') addMs += n * 3600 * 1000;
          else if (u === 'm') addMs += n * 60 * 1000;
        }
        if (addMs > 0) resetsAt = new Date(Date.now() + addMs).toISOString();
      }
    }
  };

  for (const [k, v] of Object.entries(node)) {
    if (!/reset|refresh|expire|until/i.test(k)) continue;
    normalizeVal(v);
    if (resetsAt) break;
  }
  return { resetsAt, resetsIn };
}

function parseAgyUsagePayload(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  const windows = [];

  const pushWindow = (groupName, label, usedPct, leftPct, resetsAt, resetsIn) => {
    let pctUsed = null;
    if (usedPct != null && Number.isFinite(Number(usedPct))) pctUsed = Math.round(Number(usedPct));
    else if (leftPct != null && Number.isFinite(Number(leftPct))) pctUsed = Math.round(100 - Number(leftPct));
    if (pctUsed == null) return;
    pctUsed = Math.min(100, Math.max(0, pctUsed));
    const fullLabel = groupName ? `${groupName} · ${label}` : label;
    windows.push({
      group: groupName || 'Antigravity',
      label: fullLabel,
      shortLabel: label,
      percentUsed: pctUsed,
      percentLeft: 100 - pctUsed,
      resetsAt: resetsAt || null,
      resetsIn: resetsIn || null,
    });
  };

  try {
    const json = JSON.parse(text);
    const visit = (node, groupHint = '', inheritedReset = null) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) visit(item, groupHint, inheritedReset);
        return;
      }
      const nextGroup = node.group || node.groupName || node.family || node.category || node.name || groupHint;
      const ownReset = extractResetFromNode(node);
      const effectiveReset = ownReset.resetsAt || ownReset.resetsIn ? ownReset : (inheritedReset || { resetsAt: null, resetsIn: null });

      const hasPct =
        node.percentUsed != null || node.usedPercent != null || node.used_percent != null ||
        node.percentLeft != null || node.remainingPercent != null || node.remaining_percent != null ||
        node.remainingFraction != null || node.remaining_fraction != null;
      if (hasPct) {
        let left = node.percentLeft ?? node.remainingPercent ?? node.remaining_percent ?? null;
        if (left == null && (node.remainingFraction != null || node.remaining_fraction != null)) {
          left = Number(node.remainingFraction ?? node.remaining_fraction) * 100;
        }
        const used = node.percentUsed ?? node.usedPercent ?? node.used_percent ?? null;
        const lbl = node.label || node.window || node.period || node.limitType || node.name || 'Limit';
        pushWindow(groupHint && groupHint !== lbl ? groupHint : '', lbl, used, left, effectiveReset.resetsAt, effectiveReset.resetsIn);
        return;
      }
      for (const [k, v] of Object.entries(node)) {
        if (v && typeof v === 'object') {
          const hint = ['groups', 'buckets', 'quotas', 'windows', 'limits', 'models', 'plan', 'usage', 'data'].includes(k)
            ? nextGroup
            : (nextGroup || k);
          visit(v, hint, effectiveReset);
        }
      }
    };
    visit(json, '', null);
    if (windows.length) {
      return { reportedAt: new Date().toISOString(), windows: projectAutoResets(windows) };
    }
  } catch {
    // Fall through to text parser
  }

  let currentGroup = '';
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(Gemini|Claude|GPT|Third[- ]party)/i.test(line) && !/\d+%/.test(line)) {
      currentGroup = line.replace(/:$/, '').trim();
      continue;
    }
    const m = line.match(/^(Weekly(?:\s+limit)?|5h(?:\s+limit)?|Daily(?:\s+limit)?|[A-Za-z0-9\s/-]+?)\s+(\d+(?:\.\d+)?)%\s*(left|used|remaining)?/i);
    if (m) {
      const lbl = m[1].trim();
      const val = Number(m[2]);
      const isLeft = !m[3] || /left|remaining/i.test(m[3]);
      let resetsIn = null;
      const next = lines[i + 1] || '';
      const rm = next.match(/Resets?\s+in\s+(.+)/i) || line.match(/Resets?\s+in\s+([^)|]+)/i);
      if (rm) resetsIn = rm[1].trim();
      pushWindow(currentGroup, lbl, isLeft ? null : val, isLeft ? val : null, null, resetsIn);
    }
  }
  return windows.length ? { reportedAt: new Date().toISOString(), windows: projectAutoResets(windows) } : null;
}

function triggerAgyCliUsageRefresh() {
  if (agyCliCache.running) return agyCliCache.running;
  const bin = findAgyBinary();
  if (!bin) {
    agyCliCache = { ts: Date.now(), data: { cliInstalled: false, cliPath: null, windows: [] }, running: null };
    return Promise.resolve(agyCliCache.data);
  }
  agyCliCache.running = (async () => {
    try {
      const { stdout } = await execFileAsync(bin, ['usage', '--json'], {
        timeout: 10_000,
        maxBuffer: 2 * 1024 * 1024,
        env: { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || ''}` },
      });
      const parsed = parseAgyUsagePayload(stdout);
      const data = {
        cliInstalled: true,
        cliPath: bin,
        reportedAt: parsed?.reportedAt || new Date().toISOString(),
        windows: parsed?.windows || [],
        cliError: parsed?.windows?.length ? null : 'Signed out or unrecognized output',
      };
      agyCliCache = { ts: Date.now(), data, running: null };
      fastCache.ts = 0;
      return data;
    } catch (err) {
      const msg = String(err?.stderr || err?.message || 'agy usage failed').trim().slice(0, 180);
      const data = {
        cliInstalled: true,
        cliPath: bin,
        reportedAt: new Date().toISOString(),
        windows: agyCliCache.data?.windows || [],
        cliError: msg,
      };
      agyCliCache = { ts: Date.now(), data, running: null };
      return data;
    }
  })();
  return agyCliCache.running;
}

function inspectAntigravityUsage(force = false) {
  const now = Date.now();
  if (force || !agyCliCache.data || now - agyCliCache.ts >= AGY_CLI_TTL_MS) {
    triggerAgyCliUsageRefresh();
  }
  const cli = agyCliCache.data || { cliInstalled: Boolean(findAgyBinary()), cliPath: findAgyBinary(), windows: [] };
  const cliWindows = projectAutoResets(cli.windows || [], now);

  let dirs = null;
  try {
    dirs = fs.readdirSync(AG_BRAIN_DIR);
  } catch {
    dirs = null;
  }
  const cut24 = now - 24 * 3600 * 1000;
  const cut7d = now - 7 * 24 * 3600 * 1000;
  let turns24 = 0, input24 = 0, output24 = 0;
  let turns7d = 0, input7d = 0, output7d = 0;
  let latestAt = null, latestMs = 0;

  if (Array.isArray(dirs)) {
    for (const convId of dirs) {
      const tPath = path.join(AG_BRAIN_DIR, convId, '.system_generated', 'logs', 'transcript.jsonl');
      const st = safeStat(tPath);
      if (!st || st.mtimeMs < cut7d) continue;
      const tail = readTailUtf8(tPath, 2 * 1024 * 1024);
      for (const l of tail.split('\n')) {
        if (!l || l.length > 100_000 || !l.includes('"PLANNER_RESPONSE"')) continue;
        try {
          const o = JSON.parse(l);
          if (o.type !== 'PLANNER_RESPONSE') continue;
          const tsMs = Date.parse(o.created_at || '') || 0;
          if (!tsMs || tsMs < cut7d) continue;
          const inp = Number(o.input_tokens || 0);
          const out = Number(o.output_tokens || 0);
          turns7d++; input7d += inp; output7d += out;
          if (tsMs >= cut24) { turns24++; input24 += inp; output24 += out; }
          if (tsMs > latestMs) { latestMs = tsMs; latestAt = o.created_at; }
        } catch {
          // skip
        }
      }
    }
  }

  return {
    available: Boolean(dirs || cliWindows.length),
    quotaPctExposed: cliWindows.length > 0,
    cliInstalled: Boolean(cli.cliInstalled),
    cliError: cli.cliError || null,
    reportedAt: cli.reportedAt || latestAt,
    windows: cliWindows,
    turns24, input24, output24,
    turns7d, input7d, output7d,
    latestAt,
  };
}

export async function getSystemData({ cfg, pushSubCount = 0, activeSessions24h = null, force = false } = {}) {
  const now = Date.now();
  if (!force && fastCache.data && now - fastCache.ts < FAST_TTL_MS) {
    return { ...fastCache.data, pushSubCount, activeSessions24h: activeSessions24h || fastCache.data.activeSessions24h };
  }

  if (force || !heavyCache.data || now - heavyCache.ts >= HEAVY_TTL_MS) {
    triggerHeavyRefresh(cfg);
  }
  const heavy = heavyCache.data || {
    measuring: true,
    measuredAt: null,
    repoSizeKB: null,
    repoSizeLabel: 'Measuring...',
    srcSizeKB: null,
    srcSizeLabel: 'Measuring...',
    gitSizeKB: null,
    gitSizeLabel: 'Measuring...',
    worktreesSizeKB: null,
    worktreesSizeLabel: 'Measuring...',
    srcFileCount: null,
    repoFileCount: null,
    codeStats: null,
    bundle: null,
    offenders: [],
  };

  const rp = cfg.resolvedPaths;
  const lowDiskGB = cfg.limits?.lowDiskGB || 60;
  const [git, runtime, ...driveResults] = await Promise.all([
    inspectGitFast(rp.repoRoot),
    inspectHostRuntime(cfg.dataDir, cfg.console?.tunnelHost),
    ...(rp.drives || []).map(async (d) => {
      const info = await dfInfo(d.path, lowDiskGB);
      return info ? { label: d.label, ...info } : null;
    }),
  ]);

  const drives = driveResults.filter(Boolean);
  const backups = inspectBackups(rp.backups);
  const translations = inspectTranslations(rp.translationsDir);
  const builds = inspectBuilds(rp, git.headCommitMs);
  const llmUsage = {
    claude: inspectClaudeUsage(cfg.dataDir, rp.sessionFilters?.claudeProjectMatch),
    codex: inspectCodexUsage(),
    antigravity: inspectAntigravityUsage(force),
  };

  const payload = {
    updatedAt: new Date().toISOString(),
    backups,
    git,
    heavy,
    drives,
    translations,
    builds,
    llmUsage,
    runtime,
    pushSubCount,
    activeSessions24h,
  };

  fastCache = { ts: now, data: payload };
  return payload;
}
