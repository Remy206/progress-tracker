#!/usr/bin/env node
// progress-chat: the Claude Code progress card, for the Chat tab of Claude Desktop.
// Zero-dependency MCP server (stdio, JSON-RPC 2.0) with an MCP App view (ui://progress-chat/card.html).
// Reuses the Code plugin's mascot and translations, so the card looks the same.
// Run with: node --experimental-strip-types server.mjs   (Node >= 22.6)

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
// The Claude Code plugin's hooks folder: next to this folder as progress-tracker/ (installed) or claude-code/ (repo).
const HOOKS = process.env.PT_HOOKS || [path.join(HERE, '..', 'progress-tracker', 'hooks'), path.join(HERE, '..', 'claude-code', 'hooks')].find(d => fs.existsSync(path.join(d, 'mascot.ts'))) || path.join(HERE, '..', 'progress-tracker', 'hooks')
const HOME = os.homedir()
const CODE_LIVE = process.env.CLAUDE_SESSION_LIVE_PATH || path.join(HOME, '.claude', 'claude-session-live.json')
const UI_URI = 'ui://progress-chat/card.html'
const UI_MIME = 'text/html;profile=mcp-app'
const VERSION = '0.5.0'
const FLOAT_APP = process.env.PROGRESS_FLOAT_APP || (process.platform === 'win32' ? path.join(HERE, 'float-win', 'ProgressFloat.exe') : path.join(HERE, 'float', 'Progress Float.app'))
const IDLE_AFTER_DONE_MS = 20 * 1000
const httpAt = process.argv.indexOf('--http')
const STATE_FILE = process.env.PROGRESS_CHAT_STATE || path.join(HOME, '.claude', 'progress-chat-state.json')
const VIS_FILE = process.env.PROGRESS_CHAT_VIS || path.join(HOME, '.claude', 'progress-chat-vis.json')

// ---------- shared pieces from the Code plugin (fallbacks if they cannot load) ----------
let M = null
let I = null
try { M = await import(pathToFileURL(path.join(HOOKS, 'mascot.ts')).href) } catch (err) { log('mascot.ts not loaded: ' + err.message) }
try { I = await import(pathToFileURL(path.join(HOOKS, 'i18n.ts')).href) } catch (err) { log('i18n.ts not loaded: ' + err.message) }
const T = s => (I && s ? I.T(s) : s)
const mascotSvg = (mood, tier) => (M ? M.mascotSvg(mood, tier) : '')
const tierOf = m => (M && m ? M.tierOf(m) : '')

function log(msg) { try { process.stderr.write(`[progress-chat] ${msg}\n`) } catch {} }

const GREEN = '#22c55e', GREEN_HI = '#4ade80', RED = '#ef4444', RED_HI = '#f87171', BLUE = '#2563EB', BLUE_HI = '#38BDF8'

// ---------- small helpers ported from register.tsx ----------
const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const short = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s }
function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}
function firstSentence(t) { const m = oneLine(t).match(/^(.{20,}?[.!?])(\s|$)/); return m ? m[1] : oneLine(t) }

function barSvg(pct, isBad, isWorking, w = 320, h = 18, colors) {
  const fill = Math.max(pct > 0 ? h : 0, Math.round((pct / 100) * w))
  const c1 = isBad ? RED : colors ? colors[0] : GREEN
  const c2 = isBad ? RED_HI : colors ? colors[1] : GREEN_HI
  const shimmer = isWorking && !isBad && fill > 0
    ? `<rect x="-60" y="0" width="60" height="${h}" fill="url(#s)" clip-path="url(#c)"><animate attributeName="x" from="-60" to="${fill}" dur="1.6s" repeatCount="indefinite"/></rect>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none">` +
    `<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>` +
    `<linearGradient id="s" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<clipPath id="c"><rect width="${fill}" height="${h}" rx="${h / 2}"/></clipPath></defs>` +
    `<rect width="${w}" height="${h}" rx="${h / 2}" fill="#888" fill-opacity=".25"/>` +
    (fill > 0 ? `<rect width="${fill}" height="${h}" rx="${h / 2}" fill="url(#g)"/>` : '') + shimmer + `</svg>`
}

function stepStripSvg(steps, w = 380, h = 10) {
  const n = Math.max(1, steps.length)
  const gap = n > 16 ? 2 : 4
  const sw = (w - gap * (n - 1)) / n
  const segs = steps.map((s, i) => {
    const x = (i * (sw + gap)).toFixed(1)
    const fill = s.status === 'completed' ? GREEN : s.status === 'in_progress' ? '#F59E0B' : '#888'
    const op = s.status === 'pending' ? '.3' : '1'
    const pulse = s.status === 'in_progress' ? `<animate attributeName="opacity" values="1;.45;1" dur="1.6s" repeatCount="indefinite"/>` : ''
    return `<rect x="${x}" y="0" width="${sw.toFixed(1)}" height="${h}" rx="${Math.min(h / 2, 3)}" fill="${fill}" fill-opacity="${op}">${pulse}</rect>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none">${segs}</svg>`
}

function parseProgress(text) {
  const tail = text.slice(-4000)
  const lines = tail.split(/[\r\n]+/).map(x => x.trim()).filter(Boolean)
  const line = short(lines[lines.length - 1] ?? '', 90)
  let best = {}
  for (const m of tail.matchAll(/(\d+)\s*(?:\/|of)\s*(\d+)/gi)) {
    const a = Number(m[1]), b = Number(m[2])
    if (b > 0 && a <= b && b < 1e7) best = { done: a, total: b }
  }
  if (best.total === undefined) for (const m of tail.matchAll(/(\d{1,3}(?:\.\d+)?)\s?%/g)) { const v = Number(m[1]); if (v <= 100) best = { done: Math.round(v), total: 100 } }
  if (best.total === undefined) {
    const secs = (h, m, x) => Number(h) * 3600 + Number(m) * 60 + Number(x)
    const d = text.slice(0, 20000).match(/Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/)
    const ts = [...tail.matchAll(/(?:out_)?time=\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g)]
    const t = ts[ts.length - 1]
    if (d && t) { const total = secs(d[1], d[2], d[3]); if (total > 0) best = { done: Math.min(100, Math.round((secs(t[1], t[2], t[3]) / total) * 100)), total: 100 } }
  }
  if (best.total === undefined) for (const m of tail.matchAll(/frame[=:\s]+(\d+)/gi)) best = { done: Number(m[1]) }
  return { ...best, line }
}

function formatTailPath(raw, maxLen = 58) {
  const norm = raw.trim()
  if (norm.length <= maxLen) return norm
  const parts = norm.split('/').filter(Boolean)
  const tail3 = parts.slice(-3).join('/'), tail2 = parts.slice(-2).join('/')
  if (tail3.length + 2 <= maxLen) return `…/${tail3}`
  if (tail2.length + 2 <= maxLen) return `…/${tail2}`
  const last = parts[parts.length - 1] ?? norm
  return last.length + 2 <= maxLen ? `…/${last}` : `…${last.slice(-(maxLen - 1))}`
}

function fileBadgeInfo(raw, isDir = false) {
  if (isDir) return { badge: 'DIR', color: '#FACC15' }
  const ext = (raw.split('.').pop() ?? '').toLowerCase()
  if (/^(mp4|mov|mkv|webm|avi)$/.test(ext)) return { badge: ext.toUpperCase(), color: '#C084FC' }
  if (/^(png|jpe?g|webp|gif|svg|psd)$/.test(ext)) return { badge: ext === 'jpeg' ? 'JPG' : ext.toUpperCase(), color: '#60A5FA' }
  if (/^(wav|mp3|m4a|flac|ogg)$/.test(ext)) return { badge: ext.toUpperCase(), color: '#FBBF24' }
  if (ext === 'aep' || ext === 'jsx') return { badge: ext === 'aep' ? 'AE' : 'JSX', color: '#A78BFA' }
  if (ext === 'prproj') return { badge: 'PR', color: '#A78BFA' }
  if (ext === 'blend') return { badge: '3D', color: '#FB923C' }
  if (/^(tsx?|jsx?|mjs|cjs|py|sh|ps1)$/.test(ext)) return { badge: ext.toUpperCase(), color: '#4ADE80' }
  if (/^(md|json|srt|ass|vtt|txt|csv|pdf|html)$/.test(ext)) return { badge: ext.toUpperCase(), color: '#94A3B8' }
  return { badge: (ext.slice(0, 4) || 'FILE').toUpperCase(), color: '#94A3B8' }
}

const xp = p => String(p ?? '').replace(/^~(?=\/|$)/, HOME)
const isDir = p => { try { return fs.statSync(p).isDirectory() } catch { return false } }
const exists = p => { try { fs.statSync(p); return true } catch { return false } }

// ---------- state ----------
let seq = 0
let card = null
let pins = []          // [{path,label}]
const snaps = new Map() // seq -> {cardId, line, pct, done}

// Claude Desktop can run several copies of this server (one for the model's calls, one for the card view),
// so the card state lives in a file every copy reads, not in memory.
let lang = ''
let viewSeq = 0 // seq of the newest card shown in the chat: only that one stays live
function load() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
    seq = s.seq || 0; viewSeq = s.viewSeq || 0; card = s.card || null; pins = s.pins || []; lang = s.lang || ''
    snaps.clear(); for (const [k, v] of s.snaps || []) snaps.set(Number(k), v)
    if (I && lang) I.setLang(lang)
  } catch {}
}
function save() {
  try {
    const tmp = `${STATE_FILE}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ seq, viewSeq, card, pins, lang: I ? I.getLang() : '', snaps: [...snaps].slice(-300) }))
    fs.renameSync(tmp, STATE_FILE)
  } catch (err) { log('save failed: ' + err.message) }
}

function newCard(project) {
  const now = Date.now()
  card = {
    id: `c${now.toString(36)}`, project: project || 'Progress', steps: [], log: [], renders: [], pictures: [],
    startedAt: now, lastAt: now, calls: 0, stepKey: '', stepCalls: 0, stepStartedAt: now, stepDurations: [],
    lastAction: '', tier: card?.tier ?? '', finishedAt: 0,
  }
}

function setCurrent(i) {
  card.steps.forEach((s, j) => { if (s.status === 'in_progress' && j !== i) s.status = j < i ? 'completed' : 'pending' })
  if (card.steps[i]) card.steps[i].status = 'in_progress'
}

function applyArgs(a) {
  const now = Date.now()
  const title = oneLine(a.project || a.title || '')
  if (!card || (title && title !== card.project && (card.finishedAt || card.steps.length || card.calls > 0))) newCard(title)
  else if (title) card.project = title
  if (a.model) card.tier = tierOf(String(a.model))

  if (Array.isArray(a.steps) && a.steps.length) {
    const old = new Map(card.steps.map(s => [s.content, s.status]))
    card.steps = a.steps.map(x => {
      const content = oneLine(typeof x === 'string' ? x : x?.content ?? '')
      const given = typeof x === 'object' && ['pending', 'in_progress', 'completed'].includes(x?.status) ? x.status : undefined
      return { content, status: given ?? old.get(content) ?? 'pending' }
    })
  }
  const doneList = a.done === undefined ? [] : Array.isArray(a.done) ? a.done : [a.done]
  for (const n of doneList) { const s = card.steps[Number(n) - 1]; if (s) s.status = 'completed' }
  if (a.advance) {
    const i = card.steps.findIndex(s => s.status === 'in_progress')
    if (i >= 0) card.steps[i].status = 'completed'
    const nx = card.steps.findIndex(s => s.status === 'pending')
    if (nx >= 0) card.steps[nx].status = 'in_progress'
  }
  if (typeof a.doing === 'number') setCurrent(a.doing - 1)
  if (!card.steps.some(s => s.status === 'in_progress')) {
    const nx = card.steps.findIndex(s => s.status === 'pending')
    if (nx >= 0 && a.doing === undefined) card.steps[nx].status = 'in_progress'
  }

  const cur = card.steps.find(s => s.status === 'in_progress')
  const key = cur?.content ?? ''
  if (key !== card.stepKey) {
    if (card.stepKey) card.stepDurations.push(now - card.stepStartedAt)
    card.stepKey = key; card.stepCalls = 0; card.stepStartedAt = now; card.lastAction = ''
  } else card.stepCalls++

  const acts = [...(a.action ? [a.action] : []), ...(Array.isArray(a.actions) ? a.actions : [])]
  for (const x of acts) {
    const e = typeof x === 'string' ? { action: x } : x || {}
    if (!e.action) continue
    card.log.push({ at: now, kind: e.kind || 'action', action: oneLine(e.action), detail: oneLine(e.detail || ''), status: e.status || '' })
    card.lastAction = oneLine(e.action)
  }
  if (a.note) card.log.push({ at: now, kind: 'note', action: 'note', detail: String(a.note) })
  card.log = card.log.slice(-60)

  const rs = [...(a.render ? [a.render] : []), ...(Array.isArray(a.renders) ? a.renders : [])]
  for (const r of rs) {
    if (!r?.label) continue
    const id = r.id || r.label
    const old = card.renders.find(x => x.id === id)
    const next = { id, label: r.label, done: r.done ?? old?.done ?? 0, total: r.total ?? old?.total ?? 0, status: r.status || old?.status || 'running', log: r.log ? xp(r.log) : old?.log || '', startedAt: old?.startedAt || now }
    card.renders = [next, ...card.renders.filter(x => x.id !== id)].slice(0, 4)
  }
  if (a.picture) { const pic = xp(a.picture); card.pictures = [pic, ...card.pictures.filter(p => p !== pic)].slice(0, 8) }

  const addPin = (p, label) => { if (!p) return; p = xp(p); pins = [{ path: p, label: label || path.basename(p) }, ...pins.filter(x => x.path !== p)].slice(0, 5) }
  if (a.file) addPin(a.file, a.fileLabel)
  if (a.pin) for (const x of Array.isArray(a.pin) ? a.pin : [a.pin]) typeof x === 'string' ? addPin(x) : addPin(x?.path, x?.label)
  if (a.unpin) pins = a.unpin === '*' ? [] : pins.filter(x => x.path !== xp(a.unpin) && x.label !== a.unpin)

  if (I) { const l = I.detectLang([card.project, a.note || '', ...card.steps.map(s => s.content)].join(' ')); if (l) I.setLang(l) }

  const allDone = card.steps.length > 0 && card.steps.every(s => s.status === 'completed')
  card.finishedAt = allDone ? card.finishedAt || now : 0
  card.calls++; card.lastAt = now
  seq++
  const m = measure(now)
  snaps.set(seq, { cardId: card.id, line: oneLine(cur?.content || card.lastAction || card.project), pct: m.pct, done: allDone, project: card.project })
  if (snaps.size > 300) snaps.delete(snaps.keys().next().value)
  return { seq, cardId: card.id }
}

function measure(now) {
  const total = card.steps.length
  const done = card.steps.filter(s => s.status === 'completed').length
  const cur = card.steps.find(s => s.status === 'in_progress')
  const partial = 0.9 * (1 - Math.exp(-(cur ? card.stepCalls : card.calls) / 10))
  const pct = total ? Math.min(100, Math.round(((done + (cur ? partial : 0)) / total) * 100)) : Math.round(partial * 100)
  let eta = ''
  const d = card.stepDurations
  if (total && done < total && d.length) {
    const avg = d.reduce((x, y) => x + y, 0) / d.length
    const left = Math.max(0, avg * (total - done) - (cur ? now - card.stepStartedAt : 0))
    if (avg >= 5000) eta = total - done <= 1 && left < 30000 ? 'almost done' : left < 30000 ? '' : `~${ago(left)} left`
  }
  return { total, done, pct, step: Math.min(done + 1, total), eta }
}

function renderPct(r) {
  if (r.status === 'done') return 100
  let { done, total } = r
  if (r.log) { try { const fd = fs.openSync(r.log, 'r'); const st = fs.fstatSync(fd); const len = Math.min(st.size, 24000); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd); const p = parseProgress(buf.toString('utf8')); if (p.total) { done = p.done; total = p.total } } catch {} }
  return total > 0 ? Math.max(0, Math.min(99, Math.round((done / total) * 100))) : 0
}

function codeRuns(now) {
  try {
    const j = JSON.parse(fs.readFileSync(CODE_LIVE, 'utf8'))
    return (j.runs || []).filter(r => r.status === 'running' && now - (r.updatedAt || 0) < 3 * 60 * 1000).slice(0, 3).map(r => ({
      text: oneLine(`${short(r.label || 'Claude Code', 50)}${r.stepsText ? ` · ${r.stepsText}` : ''}${r.action ? ` · ${short(r.action, 40)}` : ''}`),
      pct: r.pct ?? 0, bar: barSvg(r.pct ?? 0, false, false, 64, 6, [BLUE, BLUE_HI]), mascot: mascotSvg('run', tierOf(r.model || '')),
    }))
  } catch { return [] }
}

// The view model: every string and picture the card shows, built here so the view stays dumb.
const FR = () => (I ? I.getLang() === 'fr' : false)
function idleView(now) {
  const fr = FR()
  const last = card && card.finishedAt ? card : null
  const lastLine = card
    ? `${card.finishedAt ? '✔' : '■'} ${fr ? 'Dernière tâche' : 'Last task'} : ${short(oneLine(card.project), 60)}${card.steps.length ? ` · ${card.steps.filter(s => s.status === 'completed').length}/${card.steps.length}` : ''} · ${ago((card.finishedAt || card.lastAt) - card.startedAt)}${card.finishedAt ? ` · ${fr ? 'il y a' : ''} ${ago(now - card.finishedAt)}${fr ? '' : ' ago'}` : ''}`
    : ''
  const files = filesView()
  return {
    idle: true, cardId: card?.id ?? null, isDone: false,
    title: fr ? 'En veille · prêt pour la prochaine tâche' : 'Idle · ready for the next task',
    mascot: mascotSvg('sleep', card?.tier ?? ''),
    status: oneLine(lastLine), code: codeRuns(now), codeHead: 'Claude Code', files, renders: [], details: [],
    labels: { details: T('Details'), hide: T('Hide details'), copy: T('Copy'), open: T('Open'), pin: fr ? 'Épingler' : 'Pin' },
    last: !!last,
  }
}
function filesView() {
  if (!card) return pins.map(p => ({ path: p.path, label: p.label, pinned: true })).map(decorateFile)
  return [
    ...pins.map(p => ({ path: p.path, label: p.label, pinned: true })),
    ...card.pictures.filter(p => !pins.some(x => x.path === p)).map(p => ({ path: p, label: path.basename(p), pinned: false })),
  ].map(decorateFile)
}
function decorateFile(f) {
  f = { ...f, path: xp(f.path) }
  const dir = isDir(f.path)
  const b = fileBadgeInfo(f.path, dir)
  return { ...f, isDir: dir, badge: b.badge, color: b.color, missing: !exists(f.path), title: T(`${dir ? '📁' : f.pinned ? '⭐' : '🖼'} ${f.label}`), sub: formatTailPath(f.path, 58) }
}
function view(now) {
  if (!card || (card.finishedAt && now - card.finishedAt > IDLE_AFTER_DONE_MS)) return idleView(now)
  const m = measure(now)
  const cur = card.steps.find(s => s.status === 'in_progress')
  const isDone = !!card.finishedAt
  const stalled = !isDone && now - card.lastAt > 5 * 60 * 1000
  const barPct = isDone ? 100 : m.pct
  const cleanTitle = oneLine(card.project)
  const title = m.total && !isDone ? `${short(cleanTitle, 48)} · step ${m.step} of ${m.total}` : short(cleanTitle, 64)
  const said = [...card.log].reverse().find(x => x.kind === 'note')
  const lastAct = card.lastAction
  const status = isDone
    ? `✔ ${m.total ? `${m.total}/${m.total} steps done` : 'Done'} · ${ago((card.finishedAt || now) - card.startedAt)}`
    : stalled
      ? `⚠ No new update for ${ago(now - card.lastAt)}: long job or stuck`
      : cur?.content ? (lastAct && lastAct !== cur.content ? `${cur.content} · ${lastAct}` : cur.content) : lastAct || 'Getting started'
  const actions = card.log.filter(x => x.kind !== 'note').length
  const telemetry = [actions ? `🔧 ${actions} ${actions === 1 ? 'action' : 'actions'}` : '', pins.length ? `📌 ${pins.length}` : ''].filter(Boolean).join(' · ')
  const timeMeta = [ago((isDone ? card.finishedAt : now) - card.startedAt), isDone ? '' : m.eta].filter(Boolean).join(' · ')

  const steps = card.steps
  const total = steps.length
  const doneN = steps.filter(s => s.status === 'completed').length
  const curIdx = steps.findIndex(s => s.status === 'in_progress')
  const anchor = curIdx >= 0 ? curIdx : doneN
  const lastDone = anchor > 0 && steps[anchor - 1]?.status === 'completed' ? anchor - 1 : -1
  const nextUp = steps.map((s, i) => ({ s, i })).filter(x => x.i > anchor && x.s.status === 'pending').slice(0, 2)
  const shownMax = Math.max(anchor, ...nextUp.map(x => x.i))
  const row = (i, s) => ({ text: T(`${s.status === 'completed' ? '✔' : s.status === 'in_progress' ? '▶' : '○'} ${String(i + 1).padStart(2, ' ')}. ${short(oneLine(s.content), 80)}`), state: s.status })
  const folded = []
  if (lastDone > 0) folded.push({ text: T(`   ✔ ${lastDone} earlier steps done`), state: 'meta' })
  if (lastDone >= 0) folded.push(row(lastDone, steps[lastDone]))
  if (anchor < total) folded.push(row(anchor, steps[anchor]))
  nextUp.forEach(x => folded.push(row(x.i, x.s)))
  if (total - 1 - shownMax > 0) folded.push({ text: T(`   + ${total - 1 - shownMax} more · Details shows all`), state: 'meta' })

  const files = filesView()

  const renders = card.renders.map(r => {
    const pct = renderPct(r)
    return { pct, failed: r.status === 'failed', done: r.status === 'done', bar: barSvg(pct, r.status === 'failed', false, 64, 6), text: T(`${pct}% · ${short(oneLine(r.label), 48)} · ${r.status === 'running' ? ago(now - r.startedAt) : r.status}${r.total > 0 ? ` · ${r.done}/${r.total}` : ''}`) }
  })
  const running = renders.filter(r => !r.done && !r.failed).length

  return {
    cardId: card.id, isDone, stalled, isBad: stalled,
    title: T(title), pct: `${barPct}%`, timeMeta: T(timeMeta),
    mascot: mascotSvg(isDone ? 'victory' : stalled ? 'tired' : 'run', card.tier),
    bar: barSvg(barPct, false, !isDone && !stalled),
    status: T(short(oneLine(status), 220)), telemetry: T(telemetry),
    said: said ? T(`💬 ${short(oneLine(firstSentence(said.detail)), 260)}`) : '', saidFull: said?.detail || '',
    showSteps: total > 1, strip: total > 1 ? stepStripSvg(steps) : '', stepHead: T(`${doneN}/${total} steps done`),
    folded, allSteps: steps.map((s, i) => row(i, s)),
    renders, rendersHead: T('Renders'), rendersRunning: T(`${running} running`), rendersDoneLine: running === 0 && renders.length ? T(`✔ Renders · ${renders.length} completed`) : '',
    files, details: card.log.slice(-8).reverse().map(x => T(`${x.kind === 'note' ? '💬' : '🔧'} ${short(oneLine(x.kind === 'note' ? firstSentence(x.detail) : `${x.action}${x.detail ? ` · ${x.detail}` : ''}`), 110)} · ${ago(now - x.at)}`)),
    code: codeRuns(now), codeHead: 'Claude Code',
    labels: { details: T('Details'), hide: T('Hide details'), copy: T('Copy'), open: T('Open'), pin: FR() ? 'Épingler' : 'Pin' },
  }
}

// ---------- MCP ----------
const PROGRESS_SCHEMA = {
  type: 'object',
  properties: {
    project: { type: 'string', description: 'The task in one short sentence (<= 55 chars). Set it at the start of every request; a new project starts a new card.' },
    title: { type: 'string' },
    model: { type: 'string', description: 'Your model name (Opus, Sonnet, Haiku, Fable): the critter wears its upgrade.' },
    steps: { type: 'array', items: { type: 'string' }, description: 'Plain-language step list for this request.' },
    doing: { type: 'number', description: '1-based step now in progress.' },
    done: { oneOf: [{ type: 'number' }, { type: 'array', items: { type: 'number' } }], description: '1-based step(s) finished.' },
    advance: { type: 'boolean', description: 'Finish the current step and start the next.' },
    note: { type: 'string', description: 'One line on how the current step is going.' },
    action: { description: 'Action entry (string or {action, detail, kind, status}) for the trail.' },
    actions: { type: 'array', description: 'Several action entries.' },
    render: { type: 'object', properties: { label: { type: 'string' }, done: { type: 'number' }, total: { type: 'number' }, status: { type: 'string', enum: ['running', 'done', 'failed'] }, log: { type: 'string', description: 'Absolute path of a log the render writes: the card reads it live.' } }, required: ['label'] },
    renders: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, label: { type: 'string' }, done: { type: 'number' }, total: { type: 'number' }, status: { type: 'string', enum: ['running', 'done', 'failed'] }, log: { type: 'string' } }, required: ['label'] } },
    picture: { type: 'string', description: 'Absolute path of an image made or checked.' },
    file: { type: 'string', description: 'Absolute path of an important file or folder: pinned on the card with Open/Folder/Copy.' },
    fileLabel: { type: 'string' },
    pin: { description: 'Pin 1-5 files/folders ({path,label}, a path, or an array).' },
    unpin: { type: 'string', description: 'Path or label to unpin, or "*" for all.' },
  },
}

const TOOLS = [
  {
    name: 'progress',
    title: 'Progress card',
    description: 'SHOW the progress card in the chat (same card as in Claude Code). Call it ONCE per conversation, at your first task, with project + steps + model. It stays live: it follows every later task and shows an idle state between tasks. After this first call NEVER call progress again in the same conversation (each call adds a new card to the chat): use progress_update for every step, note, render, file and new task. Call progress again only if the user asks to see the card again.',
    inputSchema: PROGRESS_SCHEMA,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    _meta: { ui: { resourceUri: UI_URI, visibility: ['model', 'app'] }, 'ui/resourceUri': UI_URI },
  },
  {
    name: 'progress_update',
    title: 'Update the progress card',
    description: 'Update the progress card already shown in the chat, in place (no new card). Use it for every step (advance or doing/done + a one-line note), actions, renders, pictures, pinned files, at the end with every step done, and to start a NEW task (new project + steps): the same card switches to it. If no card was shown yet in this conversation, call progress once first.',
    inputSchema: PROGRESS_SCHEMA,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'progress_state',
    title: 'Progress card state (view only)',
    description: 'Used by the card view to refresh itself.',
    inputSchema: { type: 'object', properties: { cardId: { type: 'string' }, seq: { type: 'number' }, ctx: { type: 'object' } } },
    _meta: { ui: { resourceUri: UI_URI, visibility: ['app'] } },
  },
  {
    name: 'progress_open',
    title: 'Open a pinned file (view only)',
    description: 'Used by the card view: opens a file shown on the card, or shows it in Finder.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, folder: { type: 'boolean' } }, required: ['path'] },
    _meta: { ui: { resourceUri: UI_URI, visibility: ['app'] } },
  },
]

// If the user quit Progress Float, the next card update (from any chat) opens it again, in the background.
let floatCheckedAt = 0
function ensureFloat() {
  if (!['darwin', 'win32'].includes(process.platform) || process.env.PROGRESS_FLOAT_OFF === '1' || httpAt >= 0) return
  const now = Date.now()
  if (now - floatCheckedAt < 15000) return
  floatCheckedAt = now
  if (!exists(FLOAT_APP)) return
  if (process.platform === 'win32') {
    execFile('tasklist', ['/FI', 'IMAGENAME eq ProgressFloat.exe', '/NH'], { windowsHide: true }, (err, out) => {
      if (!err && /ProgressFloat\.exe/i.test(out)) return
      try { spawn(FLOAT_APP, [], { detached: true, stdio: 'ignore' }).unref(); log('Progress Float relaunched') } catch (e2) { log('float relaunch failed: ' + e2.message) }
    })
    return
  }
  execFile('/usr/bin/pgrep', ['-x', 'ProgressFloat'], err => {
    if (!err) return // running (a hidden window comes back by itself at the next update)
    execFile('/usr/bin/open', ['-g', '-a', FLOAT_APP], e2 => log(e2 ? 'float relaunch failed: ' + e2.message : 'Progress Float relaunched'))
  })
}

function callTool(name, args = {}) {
  load()
  const now = Date.now()
  if (name === 'progress' || name === 'progress_update') {
    ensureFloat()
    const r = applyArgs(args)
    if (name === 'progress') viewSeq = r.seq
    save()
    const m = measure(now)
    const cur = card.steps.find(s => s.status === 'in_progress')
    const base = card.finishedAt ? `Progress card: done (${card.project}).` : `Progress card updated: ${card.project}${m.total ? ` · step ${m.step}/${m.total}${cur ? ` (${cur.content})` : ''}` : ''} · ${m.pct}%.`
    const text = name === 'progress' ? `${base} The card is now shown and stays live. For everything else in this conversation (steps, notes, new tasks) call progress_update, never progress again.` : base
    // Only the card-opening call needs the view; updates stay one short line in Claude's context.
    return name === 'progress'
      ? { content: [{ type: 'text', text }], structuredContent: { cardId: r.cardId, seq: r.seq, view: view(now) } }
      : { content: [{ type: 'text', text }] }
  }
  if (name === 'progress_state') {
    if (args.vis) {
      // The Chat card's visibility, read by Progress Float (hidden = Code tab or Claude out of sight).
      const v = String(args.vis).slice(0, 12)
      try { const tmp = VIS_FILE + '.tmp' + process.pid; fs.writeFileSync(tmp, JSON.stringify({ vis: v, at: Number(args.at) || Date.now() })); fs.renameSync(tmp, VIS_FILE) } catch {}
      log('chat visibility: ' + v)
      return { content: [{ type: 'text', text: 'ok' }] }
    }
    if (args.ctx) log('view host context: ' + JSON.stringify(args.ctx).slice(0, 400))
    const mine = snaps.get(Number(args.seq)) || null
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: { latestSeq: seq, viewSeq, currentCardId: card?.id ?? null, mine, view: view(now) } }
  }
  if (name === 'progress_open') {
    const p = String(args.path || '')
    const allowed = pins.some(x => x.path === p) || card?.pictures.includes(p) || card?.renders.some(r => r.log === p)
    if (!allowed) return { isError: true, content: [{ type: 'text', text: 'Only files shown on the card can be opened.' }] }
    const argv = process.platform === 'darwin' ? (args.folder && !isDir(p) ? ['-R', p] : [p])
      : process.platform === 'win32' && args.folder && !isDir(p) ? [`/select,${p.replace(/\//g, '\\')}`] : [p]
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
    execFile(cmd, argv, () => {})
    return { content: [{ type: 'text', text: `Opened ${p}` }] }
  }
  return { isError: true, content: [{ type: 'text', text: `Unknown tool ${name}` }] }
}

function readHtml() {
  return fs.readFileSync(path.join(HERE, 'card.html'), 'utf8')
}

function handle(msg) {
  const { id, method, params } = msg
  const ok = result => send({ jsonrpc: '2.0', id, result })
  const fail = (code, message) => send({ jsonrpc: '2.0', id, error: { code, message } })
  if (id === undefined || id === null) return // notifications
  try {
    switch (method) {
      case 'initialize':
        return ok({
          protocolVersion: params?.protocolVersion || '2025-06-18',
          capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
          serverInfo: { name: 'progress-chat', title: 'Progress card', version: VERSION },
          instructions: 'Progress card for the chat. Call `progress` ONCE per conversation (first task: project <= 55 chars, steps, model) to show the card; it stays live and idles between tasks. Then use `progress_update` for everything: each step (advance + a one-line note), renders, pinned files (file/fileLabel), the end (every step done) and every new task (new project + steps). Never call `progress` twice in one conversation unless the user asks to see the card again.',
        })
      case 'ping': return ok({})
      case 'tools/list': return ok({ tools: TOOLS })
      case 'tools/call': return ok(callTool(params?.name, params?.arguments || {}))
      case 'resources/list': return ok({ resources: [{ uri: UI_URI, name: 'Progress card', mimeType: UI_MIME }] })
      case 'resources/templates/list': return ok({ resourceTemplates: [] })
      case 'prompts/list': return ok({ prompts: [] })
      case 'resources/read':
        if (params?.uri !== UI_URI) return fail(-32002, 'Resource not found')
        return ok({ contents: [{ uri: UI_URI, mimeType: UI_MIME, text: readHtml(), _meta: { ui: { prefersBorder: true, permissions: { clipboardWrite: {} } } } }] })
      default: return fail(-32601, `Method not found: ${method}`)
    }
  } catch (err) {
    log(err.stack || String(err))
    return fail(-32603, String(err.message || err))
  }
}

function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n') }

// --http <port>: serve the card to the floating window (Progress Float.app) on 127.0.0.1 only.
if (httpAt >= 0) {
  const port = Number(process.argv[httpAt + 1]) || 4478
  const http = await import('node:http')
  // Progress Float for Windows: the page and the window helper talk through here (no WebKit bridge).
  const float = { size: 0, mode: 'work', wake: 0, compact: false, reload: 0, pageAt: 0 }
  const server = http.createServer(async (req, res) => {
    try {
      if (req.url === '/float' && (req.method === 'POST' || req.method === 'GET')) {
        if (req.headers['x-progress-float'] !== '1') { res.writeHead(403); return res.end() }
        if (req.method === 'POST') {
          let body = ''
          for await (const c of req) body += c
          const m = JSON.parse(body || '{}')
          if (m.from === 'page') {
            if (typeof m.size === 'number') float.size = m.size
            if (m.mode === 'rest' || m.mode === 'work') float.mode = m.mode
            if (typeof m.wake === 'number') float.wake = m.wake
            float.pageAt = Date.now()
          } else {
            if (typeof m.compact === 'boolean') float.compact = m.compact
            if (m.reload) float.reload++
          }
        }
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        return res.end(JSON.stringify(float))
      }
      if (req.method === 'POST' && req.url === '/call') {
        // The custom header blocks other web pages (no CORS preflight answer).
        if (req.headers['x-progress-float'] !== '1') { res.writeHead(403); return res.end() }
        let body = ''
        for await (const c of req) body += c
        const { name, arguments: args } = JSON.parse(body || '{}')
        if (name !== 'progress_state' && name !== 'progress_open') { res.writeHead(403); return res.end() }
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify(callTool(name, args || {})))
      }
      if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
        return res.end(readHtml())
      }
      res.writeHead(404); res.end()
    } catch (err) { log(err.stack || String(err)); res.writeHead(500); res.end() }
  })
  // The port can still be held for a moment by a server whose app was just quit: retry for 20 s.
  let tries = 0
  server.on('error', err => {
    log('http: ' + err.message)
    if (err.code === 'EADDRINUSE' && ++tries < 40) return setTimeout(() => server.listen(port, '127.0.0.1'), 500)
    process.exit(1)
  })
  server.on('listening', () => log(`floating card on http://127.0.0.1:${port}/`))
  server.listen(port, '127.0.0.1')
  // Progress Float quit or crashed: don't stay behind holding the port.
  // (Windows has no reparenting to 1: check that the parent still runs.)
  const parent = process.ppid
  setInterval(() => {
    if (process.platform !== 'win32') { if (process.ppid === 1) process.exit(0); return }
    try { process.kill(parent, 0) } catch { process.exit(0) }
  }, 3000).unref()
} else {
  const rl = createInterface({ input: process.stdin })
  rl.on('line', line => {
    if (!line.trim()) return
    let msg
    try { msg = JSON.parse(line) } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) }
    for (const m of Array.isArray(msg) ? msg : [msg]) handle(m)
  })
  rl.on('close', () => process.exit(0))
}
log(`ready v${VERSION} (mascot ${M ? 'ok' : 'missing'}, i18n ${I ? 'ok' : 'missing'})`)
