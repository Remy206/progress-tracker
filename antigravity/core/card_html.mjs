// Self-contained HTML card renderer for Progress Tracker
// Used by hooks, sidecar watcher, and MCP server to write `<artifactDir>/progress-card.html`
// so `<agent-embed src="file:///.../progress-card.html"></agent-embed>` works inline in chat.

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export const CARD_UI_VERSION = '0.32.0'

export function renderCardHtml(vm, opts = {}) {
  const vmJson = JSON.stringify(vm).replace(/<\//g, '<\\/')
  const sidecarUrlJson = JSON.stringify(opts.sidecarUrl || '')
  const convIdJson = JSON.stringify(opts.conversationId || '')
  return `<!DOCTYPE html>
<html lang="${esc(vm.lang || 'en')}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Progress Tracker</title>
<style>
  :root {
    --bg: #14171c;
    --bg-elev: #1c2028;
    --bg-sub: #181b22;
    --border: rgba(255,255,255,0.09);
    --text: #eef2f7;
    --dim: #9aa4b4;
    --green: #38e27d;
    --red: #f16b6b;
    --gold: #ffc94a;
    --blue: #60a5fa;
    --purple: #a78bfa;
  }
  @media (prefers-color-scheme: light) {
    :root {
      --bg: #ffffff;
      --bg-elev: #f4f6f9;
      --bg-sub: #f8fafc;
      --border: rgba(15,23,42,0.12);
      --text: #0f172a;
      --dim: #64748b;
    }
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    background: transparent;
    color: var(--text);
    padding: 6px;
    font-size: 13px;
    line-height: 1.45;
  }
  .pt-card {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px 14px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .pt-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding-right: 36px;
    overflow: hidden;
    min-width: 0;
  }
  .pt-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }
  .pt-head-left {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
  }
  .pt-hero-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .pt-hero-main {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    flex: 1;
    min-width: 0;
  }
  .pt-body-stack {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-left: 66px;
    min-width: 0;
  }
  .pt-body-stack.pt-body-review {
    padding-left: 60px;
  }
  @media (max-width: 440px) {
    .pt-body-stack, .pt-body-stack.pt-body-review { padding-left: 0; }
  }
  .pt-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .pt-col {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1;
    min-width: 0;
  }
  .pt-mascot {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .pt-mascot svg, .pt-bar svg {
    display: block;
    max-width: 100%;
    height: auto;
  }
  .pt-hero-main .pt-bar {
    flex: 1 1 0%;
    min-width: 80px;
    max-width: 320px;
    width: auto;
    height: 18px;
    border-radius: 999px;
    overflow: hidden;
  }
  .pt-hero-main .pt-bar svg {
    width: 100%;
    height: 18px;
    border-radius: 999px;
  }
  .pt-hero-main .pt-bar.pt-bar-review {
    flex: 1 1 0%;
    min-width: 80px;
    max-width: 220px;
    width: auto;
    height: 10px;
  }
  .pt-hero-main .pt-bar.pt-bar-review svg {
    height: 10px;
  }
  .pt-ultra {
    color: var(--gold);
    font-weight: 700;
    font-size: 11px;
    letter-spacing: 0.04em;
  }
  .pt-title {
    font-weight: 600;
    font-size: clamp(11px, 2.65vw, 12.5px);
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 1;
  }
  .pt-one-line {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .pt-time-meta {
    font-size: 11.5px;
    color: var(--dim);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .pt-step-strip {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow: hidden;
    white-space: nowrap;
    min-width: 0;
  }
  .pt-step-pill {
    font-size: 11px;
    line-height: 1.2;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--border);
    color: var(--dim);
    background: rgba(255, 255, 255, 0.02);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 165px;
  }
  .pt-step-pill.is-done { color: var(--green); border-color: rgba(56,226,125,0.35); background: rgba(56,226,125,0.08); }
  .pt-step-pill.is-now { color: var(--blue); border-color: rgba(96,165,250,0.45); background: rgba(96,165,250,0.12); font-weight: 600; }
  .pt-skills-strip { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; min-width: 0; }
  .pt-skill-pill { font-size: 10.5px; line-height: 1.2; padding: 2px 7px; border-radius: 999px; border: 1px solid var(--border); white-space: nowrap; max-width: 190px; overflow: hidden; text-overflow: ellipsis; }
  .pt-skill-pill.is-command { color: #c4b5fd; border-color: rgba(167,139,250,0.38); background: rgba(167,139,250,0.12); font-weight: 600; }
  .pt-skill-pill.is-skill { color: #7dd3fc; border-color: rgba(56,189,248,0.34); background: rgba(56,189,248,0.10); }
  .pt-helper-badge { font-size: 10px; line-height: 1.2; padding: 1px 6px; border-radius: 999px; border: 1px solid rgba(167,139,250,0.32); background: rgba(167,139,250,0.10); color: #c4b5fd; white-space: nowrap; flex-shrink: 0; }
  .pt-meta-strip { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
  .pt-meta-pill { font-size: 10.5px; line-height: 1.2; padding: 1.5px 6.5px; border-radius: 6px; border: 1px solid var(--border); background: rgba(255,255,255,0.03); color: var(--dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pt-meta-pill.is-model { color: #e2e8f0; border-color: rgba(148,163,184,0.28); background: rgba(148,163,184,0.09); font-weight: 600; }
  .pt-meta-pill.is-warn { color: #fbbf24; border-color: rgba(251,191,36,0.35); background: rgba(251,191,36,0.10); }
  .pt-meta-pill.is-bad { color: var(--red); border-color: rgba(241,107,107,0.45); background: rgba(241,107,107,0.12); font-weight: 600; }
  .pt-seg-wrap { display: flex; align-items: center; gap: 8px; }
  .pt-seg-bar { display: flex; align-items: center; gap: 3px; flex: 1; min-width: 0; }
  .pt-seg-cell { flex: 1; height: 5px; border-radius: 999px; background: rgba(255,255,255,0.08); }
  .pt-seg-cell.is-done { background: var(--green); }
  .pt-seg-cell.is-now { background: var(--blue); }
  .pt-seg-label { font-size: 11px; color: var(--dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pt-peer-card {
    margin-top: 2px;
    padding: 7px 10px;
    border-radius: 8px;
    border: 1px solid rgba(215, 119, 87, 0.35);
    background: rgba(215, 119, 87, 0.07);
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
  }
  .pt-peer-card.is-bad { border-color: rgba(241,107,107,0.45); background: rgba(241,107,107,0.08); }
  .pt-peer-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .pt-peer-title { color: #f3b19a; font-weight: 600; font-size: 12px; flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pt-peer-badge { font-size: 10.5px; font-weight: 600; color: #f59e0b; background: rgba(245,158,11,0.14); border: 1px solid rgba(245,158,11,0.3); border-radius: 999px; padding: 1px 7px; white-space: nowrap; flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .pt-peer-bar-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .pt-peer-bar { flex: 0 0 min(240px, 100%); width: min(240px, 100%); height: 12px; border-radius: 999px; overflow: hidden; }
  .pt-peer-bar svg { display: block; width: 100%; height: 12px; border-radius: 999px; }
  .pt-peer-pct { font-weight: 700; font-size: 12px; color: #f59e0b; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pt-peer-status { font-size: 11.5px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pt-peer-card.is-agy { border-color: rgba(56, 189, 248, 0.36); background: rgba(56, 189, 248, 0.08); }
  .pt-peer-card.is-agy.is-bad { border-color: rgba(241, 107, 107, 0.45); background: rgba(241, 107, 107, 0.08); }
  .pt-peer-card.is-agy .pt-peer-title { color: #7dd3fc; }
  .pt-peer-card.is-agy .pt-peer-badge { color: #38bdf8; background: rgba(56, 189, 248, 0.14); border-color: rgba(56, 189, 248, 0.32); }
  .pt-peer-card.is-agy .pt-peer-pct { color: #38bdf8; }
  .pt-peer-btn { font-size: 10.5px; padding: 2px 7px; border-radius: 5px; border: 1px solid rgba(56, 189, 248, 0.35); background: rgba(56, 189, 248, 0.12); color: #e0f2fe; cursor: pointer; white-space: nowrap; flex-shrink: 0; }
  .pt-peer-btn:hover { background: rgba(56, 189, 248, 0.24); }
  .pt-bar-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: nowrap;
    width: 100%;
    min-width: 0;
  }
  .pt-pct {
    font-weight: 700;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .pt-dim { color: var(--dim); font-size: 12px; }
  .pt-bad { color: var(--red); font-weight: 600; font-size: 12.5px; }
  .pt-good { color: var(--green); font-weight: 600; }
  .pt-thought {
    background: var(--bg-sub);
    border-left: 3px solid var(--purple);
    padding: 5px 8px;
    border-radius: 4px;
    font-size: 12px;
    color: var(--dim);
  }
  .pt-said {
    background: var(--bg-sub);
    border-left: 3px solid var(--green);
    padding: 5px 8px;
    border-radius: 4px;
    font-size: 12px;
  }
  .pt-btn {
    background: var(--bg-elev);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 3px 9px;
    font-size: 11.5px;
    cursor: pointer;
    white-space: nowrap;
  }
  .pt-btn-details {
    font-weight: 600;
    border-color: rgba(255,255,255,0.24);
    background: var(--bg-elev);
    flex-shrink: 0;
  }
  .pt-btn:hover { filter: brightness(1.12); }
  .pt-section {
    border-top: 1px solid var(--border);
    padding-top: 8px;
    margin-top: 2px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .pt-step { font-size: 12px; }
  .pt-step.done { color: var(--green); }
  .pt-step.active { font-weight: 600; color: var(--text); }
  .pt-step.pending { color: var(--dim); }
  .pt-actions-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 110px;
    overflow-y: auto;
  }
  .pt-toast {
    font-size: 11.5px;
    color: var(--green);
    margin-left: auto;
  }
  button { touch-action: manipulation; user-select: none; -webkit-user-select: none; }
  button > svg, button > span, .pt-file-main *, .pt-icon-btn *, .pt-btn *, .pt-link-btn * { pointer-events: none; }
  .pt-file-list { display: flex; flex-direction: column; gap: 5px; }
  .pt-files-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .pt-files-heading { font-size: 11px; font-weight: 600; letter-spacing: 0.03em; text-transform: uppercase; color: var(--dim); }
  .pt-link-btn { background: transparent; border: none; color: var(--dim); font-size: 11px; padding: 1px 5px; border-radius: 4px; cursor: pointer; }
  .pt-link-btn:hover { color: var(--text); background: rgba(255,255,255,0.07); }
  .pt-file-card { display: flex; align-items: center; gap: 9px; padding: 6px 8px; border-radius: 8px; background: rgba(255,255,255,0.026); border: 1px solid rgba(255,255,255,0.075); min-width: 0; user-select: none; -webkit-user-select: none; }
  .pt-file-card:hover { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.16); }
  .pt-file-badge { flex: 0 0 38px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; font-weight: 700; background: rgba(148,163,184,0.13); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.08); }
  .pt-file-badge.is-folder { background: rgba(250,204,21,0.14); color: #fde047; border-color: rgba(250,204,21,0.25); }
  .pt-file-badge.is-video { background: rgba(56,226,125,0.14); color: #4ade80; border-color: rgba(56,226,125,0.28); }
  .pt-file-badge.is-image { background: rgba(56,189,248,0.14); color: #38bdf8; border-color: rgba(56,189,248,0.26); }
  .pt-file-badge.is-audio { background: rgba(167,139,250,0.15); color: #c4b5fd; border-color: rgba(167,139,250,0.28); }
  .pt-file-badge.is-project { background: rgba(251,146,60,0.15); color: #fb923c; border-color: rgba(251,146,60,0.28); }
  .pt-file-badge.is-code { background: rgba(96,165,250,0.14); color: #93c5fd; border-color: rgba(96,165,250,0.26); }
  .pt-file-main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; background: transparent; border: none; padding: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .pt-file-title { font-weight: 600; font-size: 12.5px; color: var(--text); max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pt-file-sub { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; color: var(--dim); max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pt-file-actions { display: flex; align-items: center; gap: 3px; flex-shrink: 0; }
  .pt-icon-btn { width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; background: transparent; color: var(--dim); border: 1px solid transparent; border-radius: 6px; padding: 0; cursor: pointer; flex-shrink: 0; transition: background 0.08s, color 0.08s, border-color 0.08s; }
  .pt-icon-btn:hover { color: var(--text); background: var(--bg-elev); border-color: rgba(255,255,255,0.14); }
  .pt-icon-btn.pt-icon-close:hover { color: #f87171; background: rgba(248,113,113,0.14); border-color: rgba(248,113,113,0.3); }
  .pt-icon-btn svg { width: 14px; height: 14px; display: block; pointer-events: none; }
</style>
</head>
<body>
<div id="root"></div>
<script>
function upgradeLegacyVm(v) {
  if (!v || typeof v !== 'object') return v;
  const flat = s => (typeof s === 'string' ? s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() : s);
  for (const k of ['title', 'head', 'line', 'status', 'summary', 'bgLine']) {
    if (v[k]) v[k] = flat(v[k]);
  }
  if (typeof v.mascotSvg === 'string') v.mascotSvg = v.mascotSvg.replace(/viewBox="0 0 28 22"/g, 'viewBox="0 0 28 18"');
  if (v.claudeBar && typeof v.claudeBar.mascotSvg === 'string') {
    v.claudeBar.mascotSvg = v.claudeBar.mascotSvg.replace(/viewBox="0 0 28 22"/g, 'viewBox="0 0 28 18"');
  }
  return v;
}
const VM = upgradeLegacyVm(${vmJson});
const SIDECAR_URL = ${sidecarUrlJson};
const CONV_ID = ${convIdJson};
let toastMsg = '';
let detailsOpen = Boolean(VM.expanded || VM.reviewOpen);

function fmtAgo(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm ' + (s % 60) + 's';
  return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
}

function copyText(txt) {
  const s = String(txt ?? '');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(s).catch(() => fallbackCopy(s));
  } else {
    fallbackCopy(s);
  }
  toastMsg = '✔ Copied path';
  render(true);
  setTimeout(() => { toastMsg = ''; render(true); }, 2000);
}

function fallbackCopy(s) {
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  } catch {}
}

function toggleDetails() {
  detailsOpen = !detailsOpen;
  render(true);
}
function toggleActions() {
  toggleDetails();
}

function escHtml(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function sendCardAction(act, p) {
  if (act === 'unpinFile' && p && Array.isArray(VM.keyFiles)) {
    const k = String(p).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
    VM.keyFiles = VM.keyFiles.filter(f => String(f.path || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase() !== k);
    render(true);
  } else if (act === 'clearFiles') {
    VM.keyFiles = [];
    render(true);
  }
  if (!SIDECAR_URL || !CONV_ID) return;
  fetch(SIDECAR_URL + '/api/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId: CONV_ID, action: act, path: p || '' })
  }).then(r => r.ok ? r.json() : null).then(data => {
    if (data && data.toast) {
      toastMsg = data.toast;
      render(true);
      setTimeout(() => { toastMsg = ''; render(true); }, 2000);
    }
  }).catch(() => {});
}

const IC_OPEN = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V10"/><path d="M9.5 2H14v4.5"/><path d="M14 2 7.5 8.5"/></svg>';
const IC_DIR = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.8h4.5A1.5 1.5 0 0 1 14 6.3v5.7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12V4.5Z"/></svg>';
const IC_COPY = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>';
const IC_X = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>';

function renderKeyFiles(kf) {
  if (!kf || !kf.length) return '';
  return '<div class="pt-section">' +
    '<div class="pt-files-header"><span class="pt-files-heading">Pinned files · ' + kf.length + '</span>' +
      '<button type="button" class="pt-link-btn" onclick="sendCardAction(\'clearFiles\')">Clear all</button></div>' +
    '<div class="pt-file-list">' + kf.map(f => {
      const title = f.title || String(f.label || '').replace(/^(?:📁|⭐)\s*/, '') || f.fileName || f.path;
      const sub = f.tailPath || f.shortPath || f.path;
      const badge = f.badge || (f.isDir ? 'DIR' : 'FILE');
      const kind = f.kind || (f.isDir ? 'folder' : 'file');
      const pJson = escHtml(JSON.stringify(f.path));
      const act = f.isDir ? 'openFolder' : 'openFile';
      return '<div class="pt-file-card">' +
        '<span class="pt-file-badge is-' + escHtml(kind) + '">' + escHtml(badge) + '</span>' +
        '<button type="button" class="pt-file-main" onclick="sendCardAction(\'' + act + '\',' + pJson + ')" title="' + escHtml(f.path) + '">' +
          '<span class="pt-file-title">' + escHtml(title) + '</span>' +
          '<span class="pt-file-sub">' + escHtml(sub) + '</span>' +
        '</button>' +
        '<div class="pt-file-actions">' +
          '<button type="button" class="pt-icon-btn" onclick="sendCardAction(\'' + act + '\',' + pJson + ')" title="' + (f.isDir ? 'Open folder' : 'Open file') + '">' + (f.isDir ? IC_DIR : IC_OPEN) + '</button>' +
          (!f.isDir ? '<button type="button" class="pt-icon-btn" onclick="sendCardAction(\'openFolder\',' + pJson + ')" title="Show in Explorer">' + IC_DIR + '</button>' : '') +
          '<button type="button" class="pt-icon-btn" onclick="copyText(' + pJson + ')" title="Copy full path">' + IC_COPY + '</button>' +
          '<button type="button" class="pt-icon-btn pt-icon-close" onclick="sendCardAction(\'unpinFile\',' + pJson + ')" title="Remove from list">' + IC_X + '</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div></div>';
}

function renderRendersBlock(r) {
  if (!r || !r.items || !r.items.length) return '';
  if (r.collapsed && !VM.expanded && r.summaryText) {
    return '<div class="pt-section"><div class="pt-one-line pt-good" title="' + escHtml(r.summaryText) + '">' + escHtml(r.summaryText) + '</div></div>';
  }
  return '<div class="pt-section">' +
    '<div class="pt-row"><span class="pt-dim" style="font-weight:600">' + escHtml(VM.labels?.renders || 'Renders') + '</span><span class="pt-dim">' + escHtml(r.runningCount || '') + '</span></div>' +
    r.items.map(it =>
      '<div class="pt-row">' +
        (it.miniBarSvg ? '<span class="pt-bar">' + it.miniBarSvg + '</span>' : '') +
        '<span class="pt-one-line ' + (it.status === 'failed' ? 'pt-bad' : it.status === 'done' ? 'pt-good' : 'pt-dim') + '" title="' + escHtml(it.text) + '">' + escHtml(it.text) + '</span>' +
      '</div>'
    ).join('') +
  '</div>';
}

function renderStepStripBlock(steps) {
  if (!steps || !steps.length || VM.expanded) return '';
  return '<div class="pt-step-strip">' + steps.map(s =>
    '<span class="pt-step-pill is-' + escHtml(s.state) + '" title="' + escHtml(s.label) + '">' + escHtml(s.label) + '</span>'
  ).join('') + '</div>';
}

function renderClaudeBarBlock(cb) {
  if (!cb) return '';
  return '<div class="pt-peer-card' + (cb.isProblem ? ' is-bad' : '') + '">' +
    '<div class="pt-peer-head">' +
      (cb.mascotSvg ? '<span class="pt-mascot" role="img" aria-label="' + escHtml(cb.mascotAlt || '') + '">' + cb.mascotSvg + '</span>' : '') +
      '<span class="pt-peer-title" title="' + escHtml(cb.title) + '">' + escHtml(cb.title) + '</span>' +
      (cb.badge ? '<span class="pt-peer-badge" title="' + escHtml(cb.badge) + '">' + escHtml(cb.badge) + '</span>' : '') +
    '</div>' +
    '<div class="pt-peer-bar-row">' +
      (cb.barSvg ? '<div class="pt-peer-bar" role="img" aria-label="' + escHtml(cb.pctText || '') + '">' + cb.barSvg + '</div>' : '') +
      '<span class="pt-peer-pct">' + escHtml(cb.pctText || '') + '</span>' +
      (cb.timeMeta ? '<span class="pt-time-meta">' + escHtml(cb.timeMeta) + '</span>' : '') +
    '</div>' +
    (cb.status ? '<div class="pt-peer-status" title="' + escHtml(cb.status) + '">' + escHtml(cb.status) + '</div>' : '') +
  '</div>';
}

function renderAgyDelegationsBlock(list) {
  if (!Array.isArray(list) || !list.length) return '';
  return list.map(d => {
    const convUri = d.convId ? 'conversation://' + d.convId : '';
    const monBtn = d.monitorPath
      ? '<button type="button" class="pt-peer-btn" onclick="sendCardAction(\'openFile\',' + escHtml(JSON.stringify(d.monitorPath)) + ')" title="' + escHtml(d.monitorPath) + '">Monitor</button>'
      : '';
    const copyBtn = convUri
      ? '<button type="button" class="pt-peer-btn" onclick="copyText(' + escHtml(JSON.stringify(convUri)) + ')" title="Copy ' + escHtml(convUri) + '">Chat ID</button>'
      : '';
    return '<div class="pt-peer-card is-agy' + (d.isProblem ? ' is-bad' : '') + '">' +
      '<div class="pt-peer-head">' +
        (d.mascotSvg ? '<span class="pt-mascot" role="img" aria-label="' + escHtml(d.mascotAlt || '') + '">' + d.mascotSvg + '</span>' : '') +
        '<span class="pt-peer-title" title="' + escHtml(d.title) + '">' + escHtml(d.title) + '</span>' +
        (d.badge ? '<span class="pt-peer-badge">' + escHtml(d.badge) + '</span>' : '') +
        monBtn + copyBtn +
      '</div>' +
      '<div class="pt-peer-bar-row">' +
        (d.barSvg ? '<div class="pt-peer-bar" role="img" aria-label="' + escHtml(d.pctText || '') + '">' + d.barSvg + '</div>' : '') +
        '<span class="pt-peer-pct">' + escHtml(d.pctText || '') + '</span>' +
        (d.timeMeta ? '<span class="pt-time-meta">' + escHtml(d.timeMeta) + '</span>' : '') +
      '</div>' +
      (d.status ? '<div class="pt-peer-status" title="' + escHtml(d.status) + '">' + escHtml(d.status) + '</div>' : '') +
    '</div>';
  }).join('');
}

function renderMetaBlock(t) {
  if (!t) return '';
  const pills = [
    t.model ? '<span class="pt-meta-pill is-model">✦ ' + escHtml(t.model) + '</span>' : '',
    t.contextText ? '<span class="pt-meta-pill' + (t.contextWarn === 'high' ? ' is-bad' : t.contextWarn === 'warn' ? ' is-warn' : '') + '">' + escHtml(t.contextText) + '</span>' : '',
    t.cacheText ? '<span class="pt-meta-pill">' + escHtml(t.cacheText) + '</span>' : '',
    t.callsText ? '<span class="pt-meta-pill">' + escHtml(t.callsText) + '</span>' : '',
  ].filter(Boolean);
  return pills.length ? '<div class="pt-meta-strip">' + pills.join('') + '</div>' : '';
}

function renderSegStepsBlock(seg, fallbackStrip) {
  if (!seg || !Array.isArray(seg.items) || !seg.items.length) return renderStepStripBlock(fallbackStrip);
  return '<div class="pt-seg-wrap"><div class="pt-seg-bar">' +
    seg.items.map(s => '<span class="pt-seg-cell is-' + escHtml(s.status) + '" title="' + escHtml(s.title) + '"></span>').join('') +
    '</div><span class="pt-seg-label">' + escHtml(seg.countText || '') + '</span></div>';
}

function renderSkillsBlock(list) {
  if (!Array.isArray(list) || !list.length) return '';
  return '<div class="pt-skills-strip">' +
    list.map(s => '<span class="pt-skill-pill is-' + escHtml(s.kind || 'skill') + '" title="' + escHtml(s.label) + '">' + escHtml(s.icon || (s.kind === 'command' ? '⚡' : '🧩')) + ' ' + escHtml(s.label) + '</span>').join('') +
  '</div>';
}

function renderHelpersBlock(h) {
  if (!h || !h.items || !h.items.length) return '';
  return '<div class="pt-section">' +
    '<div class="pt-row"><span class="pt-dim" style="font-weight:600">' + escHtml(VM.labels?.helpers || 'Helpers') + '</span><span class="pt-dim">' + escHtml(h.headerCount || '') + '</span></div>' +
    h.items.map(it => {
      const pad = it.depth > 1 ? Math.min(28, (it.depth - 1) * 12) : 0;
      return '<div class="pt-row"' + (pad ? ' style="padding-left:' + pad + 'px"' : '') + '>' +
        (it.mascotSvg ? '<span class="pt-mascot">' + it.mascotSvg + '</span>' : '') +
        (it.miniBarSvg ? '<span class="pt-bar">' + it.miniBarSvg + '</span>' : '') +
        (it.typeBadge ? '<span class="pt-helper-badge">' + escHtml(it.typeBadge) + '</span>' : '') +
        '<span class="pt-dim pt-one-line" title="' + escHtml(it.buttonText) + '">' + escHtml(it.buttonText) + '</span>' +
      '</div>';
    }).join('') +
  '</div>';
}

function renderDetailsBlock(d) {
  if (!d) return '';
  const hasRealSteps = d.stepsHeading && d.steps && d.steps.length > 0;
  const actions = (d.actions || []).slice(-6);
  if (!hasRealSteps && !actions.length) return '';
  let html = '<div class="pt-section">';
  if (hasRealSteps) {
    html += '<div class="pt-dim" style="font-weight:600">' + escHtml(d.stepsHeading) + '</div>';
    for (const s of d.steps) {
      const cls = s.status === 'completed' ? 'done' : s.status === 'in_progress' ? 'active' : 'pending';
      html += '<div class="pt-step pt-one-line ' + cls + '" title="' + escHtml(s.text) + '">' + escHtml(s.text) + '</div>';
      if (s.summary && s.status === 'in_progress') {
        html += '<div class="pt-dim pt-one-line" style="padding-left:14px;font-size:11.5px" title="' + escHtml(String(s.summary).trim()) + '">' + escHtml(String(s.summary).trim()) + '</div>';
      }
      for (const n of (s.notes || []).slice(-2)) {
        html += '<div class="pt-dim pt-one-line" style="padding-left:14px;font-size:11.5px" title="' + escHtml(String(n).trim()) + '">' + escHtml(String(n).trim()) + '</div>';
      }
    }
  }
  if (actions.length > 0) {
    if (d.actionsHeading) html += '<div class="pt-dim" style="font-weight:600;margin-top:4px">' + escHtml(d.actionsHeading) + '</div>';
    html += '<div class="pt-actions-list">';
    for (const a of actions) {
      html += '<div class="pt-one-line ' + (a.state === 'error' ? 'pt-bad' : 'pt-dim') + '" title="' + escHtml(a.text) + '">' + escHtml(a.text) + '</div>';
    }
    html += '</div>';
  }
  html += '<div style="display:flex;justify-content:flex-end;margin-top:2px"><button type="button" class="pt-link-btn" onclick="toggleDetails()">' + escHtml(VM.labels?.collapseBottom || '▴ Hide details') + '</button></div>';
  html += '</div>';
  return html;
}

function computeLiveStatus() {
  if (VM.mode !== 'live' || VM.isBig || !VM.startedAt) return VM.status || '';
  const parts = [
    VM.actionLabel || 'Working',
    VM.helpersWorkingText || ''
  ].filter(Boolean);
  return parts.join(' · ');
}

function computeLiveTime() {
  if (VM.mode !== 'live' || !VM.startedAt) return VM.timeMeta || '';
  const etaShort = VM.eta ? '~' + String(VM.eta).replace(/^about\s+/i, '') : '';
  return [fmtAgo(Date.now() - VM.startedAt), etaShort].filter(Boolean).join(' · ');
}

let cardZoneCache = { main: null, files: null, toast: null };
let pointerDownUntil = 0;

function ensureCardRoot() {
  const root = document.getElementById('root');
  if (!document.getElementById('pt-embed-card')) {
    root.innerHTML = '<div id="pt-embed-card" class="pt-card" data-ui-version="1.0.0"><div id="pt-zone-main"></div><div id="pt-zone-files"></div><div id="pt-zone-toast"></div></div>';
    cardZoneCache = { main: null, files: null, toast: null };
  }
}

function setCardZone(key, id, html) {
  const next = html || '';
  if (cardZoneCache[key] === next) return;
  const el = document.getElementById(id);
  if (!el) return;
  cardZoneCache[key] = next;
  el.innerHTML = next;
}

document.addEventListener('pointerdown', () => { pointerDownUntil = Date.now() + 900; }, true);
document.addEventListener('pointerup', () => { setTimeout(() => { pointerDownUntil = 0; }, 80); }, true);
document.addEventListener('pointercancel', () => { pointerDownUntil = 0; }, true);

function render(immediate) {
  if (!immediate && Date.now() < pointerDownUntil) return;
  ensureCardRoot();
  if (VM.mode === 'idle') {
    const idleHtml = '<div class="pt-row">' +
      '<div class="pt-mascot" role="img" aria-label="' + escHtml(VM.mascotAlt) + '">' + (VM.mascotSvg || '') + '</div>' +
      '<span class="pt-dim pt-one-line">' + escHtml(VM.text) + '</span>' +
      '</div>' +
      renderClaudeBarBlock(VM.claudeBar) +
      renderAgyDelegationsBlock(VM.agyDelegations);
    setCardZone('main', 'pt-zone-main', idleHtml);
    setCardZone('files', 'pt-zone-files', renderKeyFiles(VM.keyFiles));
    setCardZone('toast', 'pt-zone-toast', toastMsg ? '<div class="pt-toast">' + escHtml(toastMsg) + '</div>' : '');
    return;
  }

  const d = VM.cardDetails || VM.details;
  const hasDetails = Boolean(d && ((d.steps && d.steps.length > 0) || (d.actions && d.actions.length > 0)));
  const topTitle = VM.title || VM.head || VM.line || '';
  const btnLabel = detailsOpen ? (VM.labels?.hideDetails || (VM.mode === 'review' ? 'Hide review' : 'Hide details')) : (VM.labels?.showDetails || (VM.mode === 'review' ? 'Review' : 'Details'));
  let html = '<div class="pt-head-row"><div class="pt-head-left">';
  if (VM.ultraBadge) html += '<div class="pt-ultra">' + escHtml(VM.ultraBadge) + '</div>';
  html += '<div class="pt-title" title="' + escHtml(topTitle) + '">' + escHtml(topTitle) + '</div></div>';
  if (hasDetails) {
    html += '<div class="pt-actions"><button type="button" class="pt-btn pt-btn-details" onclick="toggleDetails()">' + escHtml(btnLabel) + '</button></div>';
  }
  html += '</div>';

  html += '<div class="pt-hero-row">';
  html += '<div class="pt-mascot" role="img" aria-label="' + escHtml(VM.mascotAlt) + '">' + (VM.mascotSvg || '') + '</div>';
  html += '<div class="pt-hero-main">';
  html += '<div class="pt-bar-row"><div class="pt-bar' + (VM.mode === 'review' ? ' pt-bar-review' : '') + '" role="img" aria-label="' + escHtml(VM.barAlt || '') + '">' + (VM.barSvg || '') + '</div>';
  html += '<span class="pt-pct" style="color:' + (VM.pctColor || VM.tone || 'var(--green)') + '">' + escHtml(VM.pctText || VM.leftText || VM.pctLabel || '') + '</span>';
  const liveTm = VM.mode === 'live' ? computeLiveTime() : (VM.timeMeta || '');
  if (liveTm) html += '<span id="pt-live-time" class="pt-time-meta">' + escHtml(liveTm) + '</span>';
  html += '</div></div></div>';

  html += renderMetaBlock(VM.telemetry);
  html += renderSegStepsBlock(VM.stepSegments, VM.stepStrip);
  html += renderSkillsBlock(VM.skills);
  html += renderClaudeBarBlock(VM.claudeBar);
  html += renderAgyDelegationsBlock(VM.agyDelegations);

  let bodyHtml = '';
  if (VM.bgLine) bodyHtml += '<div class="pt-one-line" style="color:' + (VM.pctColor || 'var(--blue)') + ';font-size:12px" title="' + escHtml(VM.bgLine) + '">' + escHtml(VM.bgLine) + '</div>';
  const liveSt = computeLiveStatus();
  if (liveSt) bodyHtml += '<div id="pt-live-status" class="pt-one-line ' + (VM.isBig ? 'pt-bad' : 'pt-dim') + '" title="' + escHtml(liveSt) + '">' + escHtml(liveSt) + '</div>';
  if (VM.summary) bodyHtml += '<div class="pt-dim pt-one-line" title="' + escHtml(VM.summary) + '">' + escHtml(VM.summary) + '</div>';
  if (VM.badDetail) bodyHtml += '<div class="pt-bad pt-one-line" title="' + escHtml(VM.badDetail) + '">' + escHtml(VM.badDetail) + '</div>';
  if (VM.hiccupNote) bodyHtml += '<div class="pt-dim pt-one-line">' + escHtml(VM.hiccupNote) + '</div>';
  const liveBubble = VM.liveBubble || (VM.said ? { kind: 'said', text: VM.said } : (VM.thinking ? { kind: 'thought', text: VM.thinking } : null));
  if (liveBubble) {
    bodyHtml += '<div class="pt-one-line ' + (liveBubble.kind === 'said' ? 'pt-said' : 'pt-thought') + '" title="' + escHtml(liveBubble.text) + '">' + escHtml(liveBubble.text) + '</div>';
  }
  for (const l of (VM.lines || [])) bodyHtml += '<div class="pt-dim pt-one-line" title="' + escHtml(l) + '">' + escHtml(l) + '</div>';
  if (VM.backNote) bodyHtml += '<div class="pt-dim pt-one-line">' + escHtml(VM.backNote) + '</div>';
  if (bodyHtml) {
    html += '<div class="pt-body-stack' + (VM.mode === 'review' ? ' pt-body-review' : '') + '">' + bodyHtml + '</div>';
  }

  if (VM.helpers) html += renderHelpersBlock(VM.helpers);
  if (VM.renders) html += renderRendersBlock(VM.renders);
  if (detailsOpen && d) html += renderDetailsBlock(d);
  setCardZone('main', 'pt-zone-main', html);
  setCardZone('files', 'pt-zone-files', renderKeyFiles(VM.keyFiles));
  setCardZone('toast', 'pt-zone-toast', toastMsg ? '<div class="pt-toast">' + escHtml(toastMsg) + '</div>' : '');
}

render(true);
setInterval(() => {
  if (VM.mode === 'live' && !VM.isBig && VM.startedAt) {
    const el = document.getElementById('pt-live-status');
    if (el) el.textContent = computeLiveStatus();
    const tm = document.getElementById('pt-live-time');
    if (tm) tm.textContent = computeLiveTime();
  }
}, 1000);

if (SIDECAR_URL && CONV_ID) {
  let lastSig = '';
  let lastFocusPing = 0;
  function isCardVisible() {
    return !document.hidden && window.innerWidth > 20 && window.innerHeight > 20;
  }
  async function syncWithSidecar(extraFlags) {
    if (Date.now() < pointerDownUntil) return;
    try {
      const vis = isCardVisible() ? '&visible=1' : '';
      const res = await fetch(
        SIDECAR_URL + '/api/state?cid=' + encodeURIComponent(CONV_ID) + '&embed=1' + vis + (extraFlags || ''),
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.viewModel) return;
      const sig = JSON.stringify([data.viewModel.mode, data.viewModel.mood, data.viewModel.isCompact, data.viewModel.title, data.viewModel.head, data.viewModel.pctText, data.viewModel.leftText, data.viewModel.actionLabel, data.viewModel.skills, data.viewModel.helpers?.headerCount, (data.viewModel.helpers?.items || []).map(h => h.id + ':' + h.status + ':' + h.meta), data.viewModel.lines, data.viewModel.claudeBar, data.viewModel.agyDelegations, data.viewModel.liveBubble?.text, data.viewModel.thinking, data.viewModel.said, data.viewModel.cardDetails?.steps, data.viewModel.cardDetails?.actions, data.viewModel.keyFiles]);
      if (sig !== lastSig) {
        lastSig = sig;
        for (const k of Object.keys(VM)) delete VM[k];
        Object.assign(VM, upgradeLegacyVm(data.viewModel));
        render(false);
      }
    } catch {
      // fallback silently to file-based updates if iframe blocks localhost fetch
    }
  }
  if (isCardVisible()) {
    syncWithSidecar('&mount=1');
  }
  document.addEventListener('visibilitychange', () => {
    if (isCardVisible()) syncWithSidecar('&mount=1');
  });
  window.addEventListener('pageshow', () => {
    if (isCardVisible()) syncWithSidecar('&mount=1');
  });
  window.addEventListener('focus', () => {
    const now = Date.now();
    if (isCardVisible() && now - lastFocusPing > 1200) {
      lastFocusPing = now;
      setTimeout(() => { if (Date.now() >= pointerDownUntil) syncWithSidecar('&focus=1'); }, 350);
    }
  }, { passive: true });
  setInterval(() => syncWithSidecar(''), 1600);
}
</script>
</body>
</html>`
}
