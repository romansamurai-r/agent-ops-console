// Agent Ops Console: 12-Theme Color Manager & Settings Modal
// Persists selection in localStorage and applies CSS variables live with zero reload.

export const THEME_STORAGE_KEY = 'aoc.theme.v1';
export const DEFAULT_THEME_ID = 'deep-navy';

export const CONSOLE_THEMES = [
  {
    id: 'deep-navy',
    name: 'Deep Navy',
    tag: 'Default',
    mode: 'dark',
    vibe: 'Deep space navy with warm gold and orbital teal accents',
    swatches: ['#0c1018', '#141a26', '#e6bc65', '#4cc4b0'],
    vars: {
      '--bg': '#0c1018',
      '--bg-grad': 'radial-gradient(circle at 12% 0%, rgba(228, 185, 97, 0.08), transparent 40%), radial-gradient(circle at 88% 10%, rgba(76, 196, 176, 0.07), transparent 42%), #0c1018',
      '--surface': '#141a26',
      '--surface-2': '#1c2434',
      '--surface-deep': '#0b0f17',
      '--border': '#273247',
      '--border-strong': '#3a4760',
      '--text': '#edf2fb',
      '--muted': '#98a6be',
      '--gold': '#e6bc65',
      '--gold-soft': 'rgba(230, 188, 101, 0.14)',
      '--teal': '#4cc4b0',
      '--teal-soft': 'rgba(76, 196, 176, 0.15)',
      '--amber': '#f09d51',
      '--amber-soft': 'rgba(240, 157, 81, 0.16)',
      '--red': '#eb6b76',
      '--red-soft': 'rgba(235, 107, 118, 0.16)',
      '--blue': '#6aa7ff',
      '--blue-soft': 'rgba(106, 167, 255, 0.16)',
      '--brand-bg': 'linear-gradient(135deg, #2a3754, #171e2d)',
      '--btn-primary-text': '#14171f',
      '--code-bg': 'rgba(255, 255, 255, 0.07)',
      '--backdrop-bg': 'rgba(4, 7, 13, 0.78)',
    },
  },
  {
    id: 'obsidian-oled',
    name: 'Obsidian OLED',
    tag: 'Pitch Black',
    mode: 'dark',
    vibe: 'True ink-black backdrop with razor-crisp carbon cards and champagne gold',
    swatches: ['#050608', '#0e1015', '#f0c975', '#52d1b8'],
    vars: {
      '--bg': '#050608',
      '--bg-grad': 'radial-gradient(circle at 15% 0%, rgba(240, 201, 117, 0.06), transparent 36%), radial-gradient(circle at 85% 8%, rgba(82, 209, 184, 0.05), transparent 38%), #050608',
      '--surface': '#0e1015',
      '--surface-2': '#171a22',
      '--surface-deep': '#07080b',
      '--border': '#242834',
      '--border-strong': '#383e50',
      '--text': '#f4f6fb',
      '--muted': '#8f97aa',
      '--gold': '#f0c975',
      '--gold-soft': 'rgba(240, 201, 117, 0.14)',
      '--teal': '#52d1b8',
      '--teal-soft': 'rgba(82, 209, 184, 0.15)',
      '--amber': '#f5a155',
      '--amber-soft': 'rgba(245, 161, 85, 0.16)',
      '--red': '#f06a78',
      '--red-soft': 'rgba(240, 106, 120, 0.16)',
      '--blue': '#74b0ff',
      '--blue-soft': 'rgba(116, 176, 255, 0.16)',
      '--brand-bg': 'linear-gradient(135deg, #222633, #0e1015)',
      '--btn-primary-text': '#090a0d',
      '--code-bg': 'rgba(255, 255, 255, 0.08)',
      '--backdrop-bg': 'rgba(0, 0, 0, 0.84)',
    },
  },
  {
    id: 'midnight-slate',
    name: 'Midnight Slate',
    tag: 'Modern IDE',
    mode: 'dark',
    vibe: 'Cool Linear-inspired charcoal slate with electric indigo and ice mint',
    swatches: ['#0f1117', '#171a24', '#8b85ff', '#38d9c0'],
    vars: {
      '--bg': '#0f1117',
      '--bg-grad': 'radial-gradient(circle at 14% 0%, rgba(139, 133, 255, 0.10), transparent 42%), radial-gradient(circle at 86% 12%, rgba(56, 217, 192, 0.07), transparent 40%), #0f1117',
      '--surface': '#171a24',
      '--surface-2': '#202433',
      '--surface-deep': '#10121a',
      '--border': '#2c3246',
      '--border-strong': '#404863',
      '--text': '#eef0f8',
      '--muted': '#969db6',
      '--gold': '#8b85ff',
      '--gold-soft': 'rgba(139, 133, 255, 0.16)',
      '--teal': '#38d9c0',
      '--teal-soft': 'rgba(56, 217, 192, 0.15)',
      '--amber': '#f6b25b',
      '--amber-soft': 'rgba(246, 178, 91, 0.16)',
      '--red': '#f26d85',
      '--red-soft': 'rgba(242, 109, 133, 0.16)',
      '--blue': '#6bb8ff',
      '--blue-soft': 'rgba(107, 184, 255, 0.16)',
      '--brand-bg': 'linear-gradient(135deg, #2c2d4a, #171a24)',
      '--btn-primary-text': '#0d0e17',
      '--code-bg': 'rgba(255, 255, 255, 0.07)',
      '--backdrop-bg': 'rgba(6, 7, 12, 0.80)',
    },
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost',
    tag: 'Arctic',
    mode: 'dark',
    vibe: 'Calm Scandinavian slate-blue with glacial frost cyan and aurora gold',
    swatches: ['#1d222c', '#262d3a', '#88c0d0', '#a3be8c'],
    vars: {
      '--bg': '#1d222c',
      '--bg-grad': 'radial-gradient(circle at 12% 0%, rgba(136, 192, 208, 0.10), transparent 44%), radial-gradient(circle at 88% 12%, rgba(163, 190, 140, 0.07), transparent 42%), #1d222c',
      '--surface': '#252c39',
      '--surface-2': '#2e3747',
      '--surface-deep': '#191e27',
      '--border': '#3b465a',
      '--border-strong': '#4d5b74',
      '--text': '#eceff4',
      '--muted': '#a3b0c4',
      '--gold': '#88c0d0',
      '--gold-soft': 'rgba(136, 192, 208, 0.16)',
      '--teal': '#a3be8c',
      '--teal-soft': 'rgba(163, 190, 140, 0.16)',
      '--amber': '#ebcb8b',
      '--amber-soft': 'rgba(235, 203, 139, 0.16)',
      '--red': '#d9707a',
      '--red-soft': 'rgba(217, 112, 122, 0.17)',
      '--blue': '#81a1c1',
      '--blue-soft': 'rgba(129, 161, 193, 0.18)',
      '--brand-bg': 'linear-gradient(135deg, #354257, #222936)',
      '--btn-primary-text': '#131a21',
      '--code-bg': 'rgba(255, 255, 255, 0.08)',
      '--backdrop-bg': 'rgba(14, 18, 25, 0.78)',
    },
  },
  {
    id: 'emerald-foundry',
    name: 'Emerald Foundry',
    tag: 'Forest',
    mode: 'dark',
    vibe: 'Deep evergreen obsidian with luminous emerald-mint and warm brass',
    swatches: ['#091311', '#111f1c', '#34d399', '#eab667'],
    vars: {
      '--bg': '#091311',
      '--bg-grad': 'radial-gradient(circle at 12% 0%, rgba(52, 211, 153, 0.09), transparent 42%), radial-gradient(circle at 88% 10%, rgba(234, 182, 103, 0.07), transparent 40%), #091311',
      '--surface': '#111f1c',
      '--surface-2': '#182b27',
      '--surface-deep': '#08100e',
      '--border': '#243d37',
      '--border-strong': '#33554d',
      '--text': '#ebf7f3',
      '--muted': '#90b0a6',
      '--gold': '#34d399',
      '--gold-soft': 'rgba(52, 211, 153, 0.15)',
      '--teal': '#5eead4',
      '--teal-soft': 'rgba(94, 234, 212, 0.15)',
      '--amber': '#eab667',
      '--amber-soft': 'rgba(234, 182, 103, 0.16)',
      '--red': '#f07178',
      '--red-soft': 'rgba(240, 113, 120, 0.16)',
      '--blue': '#67c8f5',
      '--blue-soft': 'rgba(103, 200, 245, 0.16)',
      '--brand-bg': 'linear-gradient(135deg, #1a3b33, #0e1c19)',
      '--btn-primary-text': '#061510',
      '--code-bg': 'rgba(255, 255, 255, 0.07)',
      '--backdrop-bg': 'rgba(4, 10, 9, 0.80)',
    },
  },
  {
    id: 'amber-terminal',
    name: 'Amber Terminal',
    tag: 'Warm Retro',
    mode: 'dark',
    vibe: 'Smoked espresso cockpit with glowing phosphor amber and copper accents',
    swatches: ['#14100b', '#1e1812', '#f5a623', '#56c7a8'],
    vars: {
      '--bg': '#14100b',
      '--bg-grad': 'radial-gradient(circle at 14% 0%, rgba(245, 166, 35, 0.10), transparent 42%), radial-gradient(circle at 86% 12%, rgba(217, 119, 87, 0.07), transparent 40%), #14100b',
      '--surface': '#1e1812',
      '--surface-2': '#292119',
      '--surface-deep': '#110d09',
      '--border': '#3d3124',
      '--border-strong': '#544332',
      '--text': '#f7f0e6',
      '--muted': '#b5a28c',
      '--gold': '#f5a623',
      '--gold-soft': 'rgba(245, 166, 35, 0.15)',
      '--teal': '#56c7a8',
      '--teal-soft': 'rgba(86, 199, 168, 0.15)',
      '--amber': '#f28b50',
      '--amber-soft': 'rgba(242, 139, 80, 0.16)',
      '--red': '#eb6a6a',
      '--red-soft': 'rgba(235, 106, 106, 0.16)',
      '--blue': '#7ab8f5',
      '--blue-soft': 'rgba(122, 184, 245, 0.16)',
      '--brand-bg': 'linear-gradient(135deg, #3c2c1b, #1d160f)',
      '--btn-primary-text': '#171007',
      '--code-bg': 'rgba(255, 240, 220, 0.08)',
      '--backdrop-bg': 'rgba(10, 8, 5, 0.80)',
    },
  },
  {
    id: 'crimson-noir',
    name: 'Crimson Noir',
    tag: 'Noir Rose',
    mode: 'dark',
    vibe: 'Deep velvet noir with sharp crimson-rose highlights and warm champagne',
    swatches: ['#130b0f', '#1d1218', '#f45b69', '#f0c078'],
    vars: {
      '--bg': '#130b0f',
      '--bg-grad': 'radial-gradient(circle at 12% 0%, rgba(244, 91, 105, 0.10), transparent 42%), radial-gradient(circle at 88% 10%, rgba(240, 192, 120, 0.07), transparent 40%), #130b0f',
      '--surface': '#1d1218',
      '--surface-2': '#291a22',
      '--surface-deep': '#0f080c',
      '--border': '#3e2733',
      '--border-strong': '#573647',
      '--text': '#f9edf1',
      '--muted': '#b898a6',
      '--gold': '#f45b69',
      '--gold-soft': 'rgba(244, 91, 105, 0.16)',
      '--teal': '#4fd1b8',
      '--teal-soft': 'rgba(79, 209, 184, 0.15)',
      '--amber': '#f0c078',
      '--amber-soft': 'rgba(240, 192, 120, 0.16)',
      '--red': '#ff7582',
      '--red-soft': 'rgba(255, 117, 130, 0.17)',
      '--blue': '#85b3ff',
      '--blue-soft': 'rgba(133, 179, 255, 0.16)',
      '--brand-bg': 'linear-gradient(135deg, #421d2b, #1d1218)',
      '--btn-primary-text': '#18080c',
      '--code-bg': 'rgba(255, 230, 240, 0.08)',
      '--backdrop-bg': 'rgba(10, 5, 8, 0.82)',
    },
  },
  {
    id: 'cyber-violet',
    name: 'Cyber Violet',
    tag: 'Synthwave',
    mode: 'dark',
    vibe: 'Deep cosmos indigo with vibrant ultraviolet and neon cyan accents',
    swatches: ['#0d0a1a', '#161129', '#c084fc', '#22d3ee'],
    vars: {
      '--bg': '#0d0a1a',
      '--bg-grad': 'radial-gradient(circle at 12% 0%, rgba(192, 132, 252, 0.12), transparent 44%), radial-gradient(circle at 88% 12%, rgba(34, 211, 238, 0.09), transparent 42%), #0d0a1a',
      '--surface': '#161129',
      '--surface-2': '#211a3b',
      '--surface-deep': '#0a0715',
      '--border': '#322854',
      '--border-strong': '#483a78',
      '--text': '#f2eeff',
      '--muted': '#a599c7',
      '--gold': '#c084fc',
      '--gold-soft': 'rgba(192, 132, 252, 0.17)',
      '--teal': '#22d3ee',
      '--teal-soft': 'rgba(34, 211, 238, 0.15)',
      '--amber': '#f6b065',
      '--amber-soft': 'rgba(246, 176, 101, 0.16)',
      '--red': '#fb7185',
      '--red-soft': 'rgba(251, 113, 133, 0.16)',
      '--blue': '#7cb8ff',
      '--blue-soft': 'rgba(124, 184, 255, 0.16)',
      '--brand-bg': 'linear-gradient(135deg, #34225e, #161129)',
      '--btn-primary-text': '#11081f',
      '--code-bg': 'rgba(235, 220, 255, 0.08)',
      '--backdrop-bg': 'rgba(6, 4, 15, 0.82)',
    },
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    tag: 'Pastel Dark',
    mode: 'dark',
    vibe: 'Cozy dark plum-charcoal with soft lavender, peach, and mint',
    swatches: ['#181825', '#1e1e2e', '#cba6f7', '#94e2d5'],
    vars: {
      '--bg': '#181825',
      '--bg-grad': 'radial-gradient(circle at 12% 0%, rgba(203, 166, 247, 0.09), transparent 42%), radial-gradient(circle at 88% 12%, rgba(148, 226, 213, 0.08), transparent 42%), #181825',
      '--surface': '#1e1e2e',
      '--surface-2': '#2a2a3f',
      '--surface-deep': '#13131f',
      '--border': '#383852',
      '--border-strong': '#4d4d6e',
      '--text': '#cdd6f4',
      '--muted': '#9ca4c2',
      '--gold': '#cba6f7',
      '--gold-soft': 'rgba(203, 166, 247, 0.16)',
      '--teal': '#94e2d5',
      '--teal-soft': 'rgba(148, 226, 213, 0.15)',
      '--amber': '#fab387',
      '--amber-soft': 'rgba(250, 179, 135, 0.16)',
      '--red': '#f38ba8',
      '--red-soft': 'rgba(243, 139, 168, 0.16)',
      '--blue': '#89b4fa',
      '--blue-soft': 'rgba(137, 180, 250, 0.16)',
      '--brand-bg': 'linear-gradient(135deg, #353152, #1e1e2e)',
      '--btn-primary-text': '#141220',
      '--code-bg': 'rgba(255, 255, 255, 0.08)',
      '--backdrop-bg': 'rgba(10, 10, 18, 0.80)',
    },
  },
  {
    id: 'tactical-olive',
    name: 'Tactical Olive',
    tag: 'Command Deck',
    mode: 'dark',
    vibe: 'Matte tactical olive-charcoal with brass khaki and radar mint accents',
    swatches: ['#10130f', '#181d16', '#d8c574', '#6ee7b7'],
    vars: {
      '--bg': '#10130f',
      '--bg-grad': 'radial-gradient(circle at 12% 0%, rgba(216, 197, 116, 0.08), transparent 40%), radial-gradient(circle at 88% 12%, rgba(110, 231, 183, 0.06), transparent 40%), #10130f',
      '--surface': '#181d16',
      '--surface-2': '#222920',
      '--surface-deep': '#0d100c',
      '--border': '#323c2f',
      '--border-strong': '#465442',
      '--text': '#eff3ec',
      '--muted': '#9ca997',
      '--gold': '#d8c574',
      '--gold-soft': 'rgba(216, 197, 116, 0.15)',
      '--teal': '#6ee7b7',
      '--teal-soft': 'rgba(110, 231, 183, 0.14)',
      '--amber': '#e9a059',
      '--amber-soft': 'rgba(233, 160, 89, 0.16)',
      '--red': '#e67272',
      '--red-soft': 'rgba(230, 114, 114, 0.16)',
      '--blue': '#7ab8e8',
      '--blue-soft': 'rgba(122, 184, 232, 0.16)',
      '--brand-bg': 'linear-gradient(135deg, #313b2d, #181d16)',
      '--btn-primary-text': '#12150f',
      '--code-bg': 'rgba(255, 255, 255, 0.07)',
      '--backdrop-bg': 'rgba(7, 9, 6, 0.80)',
    },
  },
  {
    id: 'warm-parchment',
    name: 'Warm Parchment',
    tag: 'Warm Light',
    mode: 'light',
    vibe: 'Warm sunlit linen and ink with bronze-gold and pine teal accents',
    swatches: ['#f5f0e6', '#fffcf6', '#a86f18', '#157a6b'],
    vars: {
      '--bg': '#f5f0e6',
      '--bg-grad': 'radial-gradient(circle at 12% 0%, rgba(180, 126, 36, 0.10), transparent 42%), radial-gradient(circle at 88% 10%, rgba(21, 122, 107, 0.08), transparent 42%), #f5f0e6',
      '--surface': '#fffcf6',
      '--surface-2': '#f1eadc',
      '--surface-deep': '#ebe2d1',
      '--border': '#dfd4c1',
      '--border-strong': '#c6b69b',
      '--text': '#221c15',
      '--muted': '#6b5f50',
      '--gold': '#a86f18',
      '--gold-soft': 'rgba(168, 111, 24, 0.13)',
      '--teal': '#157a6b',
      '--teal-soft': 'rgba(21, 122, 107, 0.13)',
      '--amber': '#c46419',
      '--amber-soft': 'rgba(196, 100, 25, 0.14)',
      '--red': '#c73848',
      '--red-soft': 'rgba(199, 56, 72, 0.13)',
      '--blue': '#2563b8',
      '--blue-soft': 'rgba(37, 99, 184, 0.13)',
      '--brand-bg': 'linear-gradient(135deg, #efe4cf, #e3d3b6)',
      '--btn-primary-text': '#fffdf8',
      '--code-bg': 'rgba(34, 28, 21, 0.07)',
      '--backdrop-bg': 'rgba(30, 23, 15, 0.52)',
    },
  },
  {
    id: 'clean-studio',
    name: 'Clean Studio',
    tag: 'Crisp Light',
    mode: 'light',
    vibe: 'Bright daylight workspace with crisp white cards, slate ink, and cobalt blue',
    swatches: ['#f3f6fb', '#ffffff', '#2563eb', '#0d9488'],
    vars: {
      '--bg': '#f3f6fb',
      '--bg-grad': 'radial-gradient(circle at 12% 0%, rgba(37, 99, 235, 0.08), transparent 42%), radial-gradient(circle at 88% 10%, rgba(13, 148, 136, 0.07), transparent 42%), #f3f6fb',
      '--surface': '#ffffff',
      '--surface-2': '#edf1f8',
      '--surface-deep': '#e4eaf4',
      '--border': '#d5dde9',
      '--border-strong': '#b8c4d8',
      '--text': '#111827',
      '--muted': '#5b667a',
      '--gold': '#2563eb',
      '--gold-soft': 'rgba(37, 99, 235, 0.12)',
      '--teal': '#0d9488',
      '--teal-soft': 'rgba(13, 148, 136, 0.12)',
      '--amber': '#c86a12',
      '--amber-soft': 'rgba(200, 106, 18, 0.13)',
      '--red': '#dc2626',
      '--red-soft': 'rgba(220, 38, 38, 0.12)',
      '--blue': '#1d4ed8',
      '--blue-soft': 'rgba(29, 78, 216, 0.12)',
      '--brand-bg': 'linear-gradient(135deg, #e5edfb, #d6e3f8)',
      '--btn-primary-text': '#ffffff',
      '--code-bg': 'rgba(17, 24, 39, 0.07)',
      '--backdrop-bg': 'rgba(15, 23, 42, 0.52)',
    },
  },
];

const THEME_BY_ID = new Map(CONSOLE_THEMES.map((t) => [t.id, t]));

export function getThemeById(themeId) {
  return THEME_BY_ID.get(themeId) || THEME_BY_ID.get(DEFAULT_THEME_ID);
}

export function getActiveThemeId() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && THEME_BY_ID.has(saved)) return saved;
  } catch { /* ignore */ }
  return DEFAULT_THEME_ID;
}

export function applyTheme(themeId, { persist = true } = {}) {
  const theme = getThemeById(themeId);
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.themeMode = theme.mode;
  root.style.colorScheme = theme.mode;

  for (const [prop, value] of Object.entries(theme.vars)) {
    root.style.setProperty(prop, value);
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', theme.vars['--bg']);

  if (persist) {
    try { localStorage.setItem(THEME_STORAGE_KEY, theme.id); } catch { /* ignore */ }
  }
  return theme;
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function initThemeSettings({
  toast,
  getBrandMark,
  onResetDashboard,
  onResetSysdata,
  hasCustomDashboard,
  hasCustomSysdata,
} = {}) {
  let currentTheme = applyTheme(getActiveThemeId(), { persist: false });
  let filterMode = 'all';

  const btnSettings = document.getElementById('btn-settings');
  const modal = document.getElementById('settings-modal');
  const closeBtn = document.getElementById('settings-close');
  const bodyEl = document.getElementById('settings-body');

  function renderSettingsBody() {
    if (!bodyEl) return;
    currentTheme = getThemeById(getActiveThemeId());
    const brandMark = typeof getBrandMark === 'function' ? getBrandMark() : 'AO';
    const darkCount = CONSOLE_THEMES.filter((t) => t.mode === 'dark').length;
    const lightCount = CONSOLE_THEMES.filter((t) => t.mode === 'light').length;
    const filtered = filterMode === 'all'
      ? CONSOLE_THEMES
      : CONSOLE_THEMES.filter((t) => t.mode === filterMode);

    const customDash = typeof hasCustomDashboard === 'function' ? hasCustomDashboard() : false;
    const customSys = typeof hasCustomSysdata === 'function' ? hasCustomSysdata() : false;

    const cardsHtml = filtered.map((t) => {
      const active = t.id === currentTheme.id;
      const [bg, surf, accent, second] = t.swatches;
      const textColor = t.vars['--text'];
      const borderColor = t.vars['--border'];
      const mutedColor = t.vars['--muted'];
      return `
        <button type="button" class="theme-card${active ? ' active' : ''}" data-theme-id="${esc(t.id)}" aria-pressed="${active ? 'true' : 'false'}">
          <div class="theme-preview" style="background:${bg};border-color:${borderColor};">
            <div class="theme-preview-bar" style="border-bottom-color:${borderColor};">
              <span class="theme-preview-mark" style="background:${surf};border-color:${accent};color:${accent};">${esc(brandMark)}</span>
              <span class="theme-preview-line" style="background:${textColor};opacity:0.75;width:46%;"></span>
              <span class="theme-preview-pill" style="background:${accent};"></span>
            </div>
            <div class="theme-preview-grid">
              <span class="theme-preview-tile" style="background:${surf};border-color:${borderColor};">
                <i style="background:${accent};width:55%;"></i>
                <i style="background:${mutedColor};opacity:0.55;width:78%;"></i>
              </span>
              <span class="theme-preview-tile" style="background:${surf};border-color:${borderColor};">
                <i style="background:${second};width:62%;"></i>
                <i style="background:${mutedColor};opacity:0.55;width:70%;"></i>
              </span>
            </div>
          </div>
          <div class="theme-card-meta">
            <div class="theme-card-top">
              <strong>${esc(t.name)}</strong>
              <span class="theme-card-tag">${active ? 'Active' : esc(t.tag)}</span>
            </div>
            <div class="theme-card-vibe">${esc(t.vibe)}</div>
            <div class="theme-swatches">
              ${t.swatches.map((hex) => `<span class="theme-swatch-dot" style="background:${hex};" title="${hex}"></span>`).join('')}
            </div>
          </div>
        </button>
      `;
    }).join('');

    bodyEl.innerHTML = `
      <div class="settings-section">
        <div class="settings-section-head">
          <div>
            <h4>Color Theme</h4>
            <div class="muted" style="font-size:0.82rem;">Click any palette to preview it live. Active: <strong>${esc(currentTheme.name)}</strong> (${currentTheme.mode === 'light' ? 'Light' : 'Dark'})</div>
          </div>
          <div class="filter-group" id="theme-filter-chips">
            <button type="button" class="chip${filterMode === 'all' ? ' active' : ''}" data-tfilter="all">All (${CONSOLE_THEMES.length})</button>
            <button type="button" class="chip${filterMode === 'dark' ? ' active' : ''}" data-tfilter="dark">Dark (${darkCount})</button>
            <button type="button" class="chip${filterMode === 'light' ? ' active' : ''}" data-tfilter="light">Light (${lightCount})</button>
          </div>
        </div>
        <div class="theme-grid">
          ${cardsHtml}
        </div>
      </div>

      <div class="settings-section settings-section-footer">
        <div>
          <h4 style="margin:0 0 2px;">Workspace Preferences</h4>
          <div class="muted" style="font-size:0.8rem;">Saved automatically in this browser</div>
        </div>
        <div class="settings-actions-row">
          <button type="button" class="btn btn-secondary btn-xs" id="btn-settings-reset-theme"${currentTheme.id === DEFAULT_THEME_ID ? ' disabled' : ''}>Reset Default Theme</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btn-settings-reset-dash"${customDash ? '' : ' disabled'}>Reset Dashboard Tiles</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btn-settings-reset-sysdata"${customSys ? '' : ' disabled'}>Reset Data &amp; Backups Layout</button>
        </div>
      </div>
    `;

    bodyEl.querySelectorAll('[data-tfilter]').forEach((chip) => {
      chip.addEventListener('click', () => { filterMode = chip.dataset.tfilter || 'all'; renderSettingsBody(); });
    });
    bodyEl.querySelectorAll('[data-theme-id]').forEach((card) => {
      card.addEventListener('click', () => {
        const picked = applyTheme(card.dataset.themeId, { persist: true });
        renderSettingsBody();
        if (typeof toast === 'function') toast(`Theme switched to ${picked.name}`);
      });
    });
    bodyEl.querySelector('#btn-settings-reset-theme')?.addEventListener('click', () => {
      const picked = applyTheme(DEFAULT_THEME_ID, { persist: true });
      renderSettingsBody();
      if (typeof toast === 'function') toast(`Reset theme to ${picked.name}`);
    });
    bodyEl.querySelector('#btn-settings-reset-dash')?.addEventListener('click', () => {
      if (typeof onResetDashboard === 'function') onResetDashboard();
      renderSettingsBody();
    });
    bodyEl.querySelector('#btn-settings-reset-sysdata')?.addEventListener('click', () => {
      if (typeof onResetSysdata === 'function') onResetSysdata();
      renderSettingsBody();
    });
  }

  function openSettings() {
    if (!modal) return;
    renderSettingsBody();
    modal.classList.remove('hidden');
  }
  function closeSettings() { modal?.classList.add('hidden'); }

  btnSettings?.addEventListener('click', openSettings);
  closeBtn?.addEventListener('click', closeSettings);
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeSettings(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) closeSettings(); });

  return { openSettings, closeSettings, applyTheme, getActiveThemeId };
}
