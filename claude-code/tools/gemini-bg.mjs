#!/usr/bin/env node
// gemini-bg.mjs — lance une tâche Gemini (agy) en ARRIÈRE-PLAN pendant que Claude continue.
// Usage (Bash, run_in_background: true) :
//   node ~/.claude/tools/gemini-bg.mjs --task <task.md> --out <result.md> [--model gemini-4-carbon-medium]
//        [--mode read-only|workspace-write] [--cwd <dir>] [--add-dir <dir>]... [--timeout 900]
//        [--recherche]   (obligatoire pour utiliser gemini-4-argon-* : petites recherches seulement)
// Le prompt est lu depuis --task (paquet autonome). Le résultat texte est écrit dans --out.
// Code de sortie 0 = OK, 1 = échec (le message d'erreur est aussi écrit dans --out).
// Suivi en direct (Rémy 2026-11-12) : agy tourne en stream-json ; chaque action d'Antigravity
// est écrite en une ligne "[agy] étape k/N … · X actions · <action> · <durée>" que la carte
// de progression (plugin progress-tracker) lit pour sa barre Antigravity séparée.
// /teamwork et /swarm (Rémy 2026-11-12) : ces commandes lancent des sous-agents ASYNCHRONES ; en -p,
// agy finissait son tour et quittait, ce qui tuait l'équipe. On garde donc la session ouverte
// (--input-format stream-json) et, tant que l'équipe n'a pas rendu, on relance le chef d'équipe
// pour qu'il attende/suive ses sous-agents (manage_subagents). Fin = ligne "RÉPONSE FINALE".
// /teamwork reçoit aussi [skip-interview] (sinon il attend une validation humaine impossible ici).
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const a = process.argv.slice(2);
const get = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
const all = (k) => a.flatMap((v, i) => (v === k ? [a[i + 1]] : []));

const task = get('--task'); const out = get('--out');
if (!task || !out) { console.error('Usage: --task <file> --out <file>'); process.exit(2); }
const model = get('--model', 'gemini-4-carbon-medium');
const mode = get('--mode', 'read-only');
// Argon : autorisé par Rémy (2026-11-12) UNIQUEMENT pour les petites recherches, en lecture seule.
if (/argon/i.test(model) && !(a.includes('--recherche') && mode === 'read-only')) {
  console.error('Argon seulement pour une petite recherche : ajoute --recherche (lecture seule). Sinon gemini-4-carbon-*.');
  process.exit(2);
}
const cwd = get('--cwd', process.cwd());

// Git Bash (MSYS) réécrit "/teamwork" en "C:/Program Files/Git/teamwork" : on remet le slash.
let slash = get('--slash', '').trim()
  .replace(/(^|\s)[A-Za-z]:[\\/](?:Program Files[\\/])?Git[\\/](?:usr[\\/])?/gi, '$1/');
// /teamwork : pas d'entretien interactif en arrière-plan.
if (/\/teamwork\b/.test(slash) && !/\[skip-interview\]/i.test(slash)) slash += ' [skip-interview]';
const team = /\/(teamwork|swarm)\b/.test(slash);
// Toujours en session ouverte (Rémy 2026-11-12) : en -p, agy rend parfois la main après sa 1re réponse
// sans résultat. On le relance jusqu'à sa ligne "RÉPONSE FINALE", équipe ou non.
const session = true;
const maxNudges = Number(get('--relances', '20'));
// Une équipe est lente (≈10 min même pour une petite tâche) : 40 min par défaut.
const timeoutS = Number(get('--timeout', team ? '2400' : '900'));
const finalRe = /^[ \t*#>]*R[ÉE]PONSE FINALE\b[ \t*]*:?[ \t*]*/gim;
const FINAL = 'RÉPONSE FINALE';
const nudgeSolo = "Tu n'as pas encore fini. Continue la tâche avec tes outils, sans terminer ton tour trop tôt. " +
  "Quand tout est fait, écris une ligne \"" + FINAL + "\" puis ta réponse finale complète.";
const nudgeTeam = "Ton équipe de sous-agents n'a pas encore rendu son résultat. Suis-la et attends-la avec tes outils " +
  "(manage_subagents, lecture de ses journaux) sans terminer ton tour trop tôt. Quand elle a fini, écris une ligne \"" + FINAL +
  "\" puis sa réponse finale complète. Si elle est bloquée (outil refusé, quota), relance-la ou fais le travail toi-même, puis \"" + FINAL + "\".";
const suivi ='\n\n[SUIVI] Avant de commencer, écris une ligne "PLAN: N étapes". Au début de chaque étape, écris une ligne ' +
  '"ÉTAPE k/N : <ce que tu fais>" (en français, courte). N\'utilise pas l\'outil progress-tracker : ces lignes suffisent.';
const prompt = (slash ? slash.trim() + '\n' : '') + '[DELEGATION_GUARDRAIL: GEMINI_DELEGATED_FROM_CLAUDE=1 | MODE=' + mode.toUpperCase() + ']\n' +
  'Ne rappelle jamais ask_claude ni ask_codex. Termine ta tâche et réponds.' + suivi +
  (team ? '\n[ÉQUIPE] Tu tournes sans humain. Quand ton équipe a fini, écris une ligne "' + FINAL + '" puis la réponse finale complète.'
    : '\n[FIN] Quand tout est fait, écris une ligne "' + FINAL + '" puis ta réponse finale complète.') +
  '\n\n' + readFileSync(task, 'utf8');

let agy = 'agy';
const w = spawnSync('where.exe', ['agy'], { encoding: 'utf8', windowsHide: true });
if (w.status === 0 && w.stdout.trim()) agy = w.stdout.trim().split(/\r?\n/)[0];
else if (process.env.LOCALAPPDATA) { const p = process.env.LOCALAPPDATA + '\\Microsoft\\WinGet\\Packages\\Google.AntigravityCLI_Microsoft.Winget.Source_8wekyb3d8bbwe\\agy.exe'; try { readFileSync(p); agy = p; } catch {} }

const args = [...(slash ? [] : ['--disable-slash-commands']), '--output-format', 'stream-json', '--model', model];
if (mode === 'read-only') args.push('--sandbox');
else args.push('--mode', 'accept-edits', '--dangerously-skip-permissions');
for (const d of all('--add-dir')) args.push('--add-dir', d.replace(/\\/g, '/'));
// Mode équipe : session ouverte, le prompt passe par stdin ({"event":"user","message":{"content":...}}).
if (session) args.push('--input-format', 'stream-json');
else args.push('-p', prompt);

const env = { ...process.env, GEMINI_DELEGATED_FROM_CLAUDE: '1' };
delete env.GEMINI_API_KEY; delete env.GOOGLE_API_KEY; delete env.GOOGLE_GENAI_USE_VERTEXAI;

const t0 = Date.now();
const home = homedir();
const LIVE_STATUS_PATH = process.env.CLAUDE_AGY_LIVE_PATH || join(home, '.claude', 'antigravity-live.json');
const AGY_CLI_BRAIN_DIR = join(home, '.gemini', 'antigravity-cli', 'brain');
const AGY_GUI_BRAIN_DIR = process.env.AGY_GUI_BRAIN_DIR || join(home, '.gemini', 'antigravity', 'brain');
const liveId = `agy-bg:${process.pid}:${t0}`;
const toPosix = (p) => String(p || '').replace(/\\/g, '/');
const isPidAlive = (pid) => {
  const n = Number(pid) || 0;
  if (n <= 0) return false;
  try { process.kill(n, 0); return true; } catch (err) { return err?.code === 'EPERM'; }
};
const listCliBrainDirs = () => {
  try {
    if (!existsSync(AGY_CLI_BRAIN_DIR)) return new Set();
    return new Set(readdirSync(AGY_CLI_BRAIN_DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name));
  } catch { return new Set(); }
};
const dirsBefore = listCliBrainDirs();
let discoveredConvId = '';
let monitorPath = '';
const taskLabel = (() => {
  try {
    const raw = readFileSync(task, 'utf8').replace(/\s+/g, ' ').trim();
    return raw.length <= 58 ? raw : raw.slice(0, 57) + '…';
  } catch { return 'Antigravity background job'; }
})();
const recentLog = [];
const mirrorBgMonitor = (statusStr, finalText = '') => {
  if (!discoveredConvId) return;
  try {
    const guiBrain = join(AGY_GUI_BRAIN_DIR, discoveredConvId);
    const guiLogs = join(guiBrain, '.system_generated', 'logs');
    mkdirSync(guiLogs, { recursive: true });
    const cliTr = join(AGY_CLI_BRAIN_DIR, discoveredConvId, '.system_generated', 'logs', 'transcript.jsonl');
    const guiTr = join(guiLogs, 'transcript.jsonl');
    if (existsSync(cliTr)) { try { copyFileSync(cliTr, guiTr); } catch {} }
    monitorPath = toPosix(join(guiBrain, 'MONITOR.md'));
    const sec = Math.max(0, Math.round((Date.now() - t0) / 1000));
    const md = [
      `# Claude → Gemini Background Monitor: ${taskLabel}`,
      '',
      `- **Status:** ${statusStr.toUpperCase()} (${sec}s)`,
      `- **Model:** \`${model}\` · **Mode:** \`${mode}\`${team ? ` · **Team:** \`${slash}\`` : ''}`,
      `- **Antigravity Chat:** [Open conversation](conversation://${discoveredConvId}) (\`${discoveredConvId}\`)`,
      `- **Workspace:** \`${toPosix(cwd)}\``,
      '',
      '## Live Activity',
      ...(recentLog.length ? recentLog.slice(-10).map(l => `- ${l}`) : [`- ${now}`]),
      finalText ? `\n## Output\n\n${String(finalText).slice(0, 16000)}` : '',
      '',
    ].filter(x => x !== '').join('\n');
    const tmp = `${monitorPath}.tmp-${process.pid}`;
    writeFileSync(tmp, md, 'utf8');
    try { renameSync(tmp, monitorPath); } catch { writeFileSync(monitorPath, md, 'utf8'); }
  } catch {}
};
const flushBgLive = (runStatus = 'running', endedAt = 0, finalText = '') => {
  try {
    const ts = Date.now();
    if (!discoveredConvId) {
      for (const d of listCliBrainDirs()) {
        if (!dirsBefore.has(d)) { discoveredConvId = d; break; }
      }
    }
    if (discoveredConvId) mirrorBgMonitor(runStatus, finalText);
    let existing = [];
    if (existsSync(LIVE_STATUS_PATH)) {
      try {
        const parsed = JSON.parse(readFileSync(LIVE_STATUS_PATH, 'utf8'));
        if (Array.isArray(parsed?.runs)) existing = parsed.runs;
      } catch {}
    }
    const kept = existing.filter(r => {
      if (!r || !r.id || r.id === liveId) return false;
      if (r.status === 'running') {
        const fresh = ts - (r.updatedAt || r.startedAt || 0) < 120000;
        return fresh && (!r.pid || isPidAlive(r.pid));
      }
      return ts - (r.endedAt || r.updatedAt || 0) < 120000;
    });
    const entry = {
      id: liveId,
      tool: team ? 'gemini-team' : 'gemini-bg',
      model,
      rawModel: model,
      mode,
      label: taskLabel,
      action: stepWhat ? `${stepN ? `Step ${Math.min(stepK || 1, stepN)}/${stepN}: ` : ''}${stepWhat} · ${now}` : now,
      status: runStatus,
      convId: discoveredConvId,
      monitorPath,
      cwd: toPosix(cwd),
      outputPath: toPosix(out),
      startedAt: t0,
      updatedAt: ts,
      endedAt: endedAt || 0,
      pid: process.pid,
    };
    mkdirSync(dirname(LIVE_STATUS_PATH), { recursive: true });
    const tmp = `${LIVE_STATUS_PATH}.tmp-${process.pid}`;
    const payload = JSON.stringify({ updatedAt: ts, pid: process.pid, runs: [...kept, entry].slice(-8) });
    writeFileSync(tmp, payload, 'utf8');
    try { renameSync(tmp, LIVE_STATUS_PATH); } catch { writeFileSync(LIVE_STATUS_PATH, payload, 'utf8'); }
  } catch {}
};
console.log(`[gemini-bg] démarré · ${model} · ${mode}${team ? ' · équipe ' + slash : ''}`);
const child = spawn(agy, args, { cwd, env, windowsHide: true, stdio: [session ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
const send = (m) => child.stdin.write(JSON.stringify({ event: 'user', message: { content: m } }) + '\n');
if (session) send(prompt);

let so = '', se = '', buf = '', said = '', result = null, subagents = 0, nudges = 0;
let stepK = 0, stepN = 0, stepWhat = '', actions = 0, now = 'réfléchit', last = '';
const base = (p) => String(p || '').split(/[\\/]/).pop();
const toolText = (u) => {
  const n = u.tool_name || u.tool_info?.name || 'outil';
  const p = u.tool_info?.parameters || {};
  const f = base(p.Path || p.path || p.AbsolutePath || p.TargetFile || p.file_path || p.DirectoryPath || '');
  const cmd = String(p.CommandLine || p.command || '').replace(/\s+/g, ' ').replace(/\d+\/\d+/g, '#').slice(0, 60);
  if (/read|view/i.test(n)) return '📖 lit ' + (f || 'un fichier');
  if (/write|edit|replace|create/i.test(n)) return '✏️ modifie ' + (f || 'un fichier');
  if (/command|shell|exec/i.test(n)) return '⚡ lance ' + (cmd || 'une commande');
  if (/search|grep|find|list/i.test(n)) return '🔍 cherche' + (f ? ' dans ' + f : '');
  if (/browser|url|web/i.test(n)) return '🌐 navigateur : ' + n.replace(/^browser_/, '');
  return '🔧 ' + n + (f ? ' ' + f : '');
};
const status = () => {
  const s = Math.round((Date.now() - t0) / 1000);
  const step = stepN ? `étape ${Math.min(stepK || 1, stepN)}/${stepN}${stepWhat ? ' ' + stepWhat.replace(/\d+\/\d+/g, '#').slice(0, 50) : ''} · ` : '';
  return `[agy] ${step}${actions} action${actions > 1 ? 's' : ''} · ${now} ·${s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'}`;
};
const show = () => {
  const l = status();
  if (l !== last) {
    last = l;
    console.log(l);
    recentLog.push(now);
    if (recentLog.length > 20) recentLog.shift();
    flushBgLive('running');
  }
};
flushBgLive('running');
const onEvent = (ev) => {
  if (ev.event === 'result') {
    result = ev.result;
    if (result?.conversation_id && !discoveredConvId) discoveredConvId = String(result.conversation_id);
    if (!session) return;
    const done = new RegExp(finalRe.source, 'im').test(said) || result?.status !== 'SUCCESS';
    // Relance tant que la ligne "RÉPONSE FINALE" n'est pas venue (l'équipe peut partir par
    // invoke_subagent OU par l'outil swarm : on ne se fie pas au type d'étape).
    if (!done && nudges < maxNudges) {
      nudges++; now = team ? `⏳ attend l'équipe (relance ${nudges})` : `🔁 relancé pour finir (${nudges})`; show(); send(team ? nudgeTeam : nudgeSolo);
    } else child.stdin.end(); // fin de session : agy quitte proprement
    return;
  }
  const u = ev.step_update; if (!u) return;
  if (u.step_type === 'subagent' && u.state === 'ACTIVE') { subagents++; actions++; now = '👥 lance un sous-agent'; show(); return; }
  if (u.step_type === 'agent_response' && u.text_delta) {
    said += u.text_delta;
    for (const m of said.matchAll(/PLAN\s*:\s*(\d+)/gi)) stepN = Math.max(stepN, Number(m[1]));
    for (const m of said.matchAll(/[ÉE]TAPE\s+(\d+)\s*\/\s*(\d+)\s*:?\s*([^\n]*)\n/gi)) { stepK = Number(m[1]); stepN = Number(m[2]); stepWhat = m[3].trim(); }
    now = 'écrit';
  } else if (u.step_type === 'tool' && u.state === 'ACTIVE') { actions++; now = toolText(u); }
  else if (u.step_type === 'tool' && u.state === 'ERROR') { now = '⚠ ' + toolText(u) + ' a échoué'; }
  else return;
  show();
};
child.stdout.on('data', (d) => {
  so += d; buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (line) { try { onEvent(JSON.parse(line)); } catch {} }
  }
});
child.stderr.on('data', (d) => (se += d));
// Signe de vie toutes les 30 s : la même ligne, durée à jour.
const beat = setInterval(() => { last = ''; show(); }, 30000);
const kill = setTimeout(() => {
  console.log('[gemini-bg] délai dépassé, arrêt');
  spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
}, timeoutS * 1000);

child.on('close', (code) => {
  clearInterval(beat); clearTimeout(kill);
  if (buf.trim()) { try { onEvent(JSON.parse(buf.trim())); } catch {} }
  // agy ne met parfois que son premier message dans result.response : on prend tout le texte reçu,
  // sans les lignes de suivi PLAN / ÉTAPE.
  const clean = (t) => String(t || '').split('\n').filter((l) => !/^\s*(PLAN\s*:|[ÉE]TAPE\s+\d+\s*\/)/i.test(l)).join('\n').trim();
  const r1 = clean(result?.response), r2 = clean(said);
  let text = r2.length > r1.length ? r2 : r1;
  // Mode équipe : on garde la réponse après le dernier "RÉPONSE FINALE" (pas les messages de suivi).
  if (session) { const m = [...said.matchAll(finalRe)].pop(); if (m) text = clean(said.slice(m.index + m[0].length)) || text; }
  if (result?.status && result.status !== 'SUCCESS') code = code || 1;
  const ok = code === 0 && text.trim();
  writeFileSync(out, ok ? text : `ÉCHEC (code ${code})\n\n${(se || so).slice(-4000)}`, 'utf8');
  flushBgLive(ok ? 'done' : 'error', Date.now(), ok ? text : (se || so).slice(-2000));
  console.log(`[gemini-bg] ${ok ? 'terminé' : 'échec'} en ${Math.round((Date.now() - t0) / 1000)} s · ${actions} actions → ${out}${discoveredConvId ? ` (monitor: conversation://${discoveredConvId})` : ''}`);
  process.exit(ok ? 0 : 1);
});
