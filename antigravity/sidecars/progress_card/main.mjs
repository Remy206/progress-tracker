import { SidecarApp, Response } from 'sidecar_sdk'
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import {
  loadConvState,
  saveConvState,
  syncFromAntigravity,
  backgroundNowFromState,
  buildViewModel,
  publishAntigravityIdeLive,
  getAppDataDir,
  getSidecarUrl,
  saveSidecarUrl,
  recordUiFocus,
  readUiFocus,
  ensureServerSession,
  isUserConversation,
  resolveActiveConversationId,
  unpinFileInState,
} from '../../core/tracker.mjs'
import { renderCardHtml } from '../../core/card_html.mjs'
import { T, setLang } from '../../core/i18n.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const appDataDir = getAppDataDir()
ensureServerSession(process.ppid, Date.now(), 'sidecar')

if (process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) {
  saveSidecarUrl(`http://127.0.0.1:${process.env.ANTIGRAVITY_SIDECAR_WEB_PORT}`)
}

function serveStatic(filename, contentType) {
  return () => {
    const content = readFileSync(join(__dirname, filename), 'utf-8')
    return new Response(content, {
      status: 200,
      contentType: `${contentType}; charset=utf-8`,
      headers: {
        'Cache-Control': 'no-store',
      },
    })
  }
}

function jsonResponse(payload) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    contentType: 'application/json; charset=utf-8',
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  })
}

function openFileOrFolder(targetPath, folderOnly) {
  if (!targetPath || !existsSync(targetPath)) {
    return { ok: false, missing: true }
  }
  try {
    const win = process.platform === 'win32'
    const mac = process.platform === 'darwin'
    if (win) {
      const winPath = resolve(targetPath).replace(/\//g, '\\')
      const winDir = dirname(winPath)
      const ext = (winPath.match(/\.[^.\\/]+$/)?.[0] || '').toLowerCase()
      const isDir = statSync(winPath).isDirectory()
      if (folderOnly) {
        const arg = isDir ? `"${winPath}"` : `/select,"${winPath}"`
        const child = spawn('explorer.exe', [arg], {
          detached: true,
          stdio: 'ignore',
          windowsVerbatimArguments: true,
        })
        child.unref()
      } else if (!isDir && ext === '.exe') {
        const child = spawn(winPath, [], {
          cwd: winDir,
          detached: true,
          stdio: 'ignore',
        })
        child.unref()
      } else if (!isDir && (ext === '.bat' || ext === '.cmd')) {
        const child = spawn('cmd.exe', ['/d', '/s', '/c', `start "" /D "${winDir}" "${winPath}"`], {
          detached: true,
          stdio: 'ignore',
          windowsVerbatimArguments: true,
        })
        child.unref()
      } else if (!isDir && ext === '.ps1') {
        const child = spawn(
          'cmd.exe',
          ['/d', '/s', '/c', `start "" /D "${winDir}" powershell.exe -NoExit -ExecutionPolicy Bypass -File "${winPath}"`],
          {
            detached: true,
            stdio: 'ignore',
            windowsVerbatimArguments: true,
          },
        )
        child.unref()
      } else {
        const child = spawn('cmd.exe', ['/d', '/s', '/c', `start "" "${winPath}"`], {
          detached: true,
          stdio: 'ignore',
          windowsVerbatimArguments: true,
        })
        child.unref()
      }
      return { ok: true }
    }
    const cmd = mac ? 'open' : 'xdg-open'
    const args = folderOnly ? (mac ? ['-R', targetPath] : [dirname(targetPath)]) : [targetPath]
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' })
    child.unref()
    return { ok: true }
  } catch (e) {
    return { ok: false, error: String(e?.message || e) }
  }
}

// Compute a fingerprint that ignores second-by-second clock ticks so <agent-embed> never flickers,
// while updating immediately whenever steps, % progress, actions, thoughts, renders, helpers, or status change.
function vmFingerprint(vm) {
  const d = vm.cardDetails || vm.details
  return JSON.stringify({
    mode: vm.mode,
    mood: vm.mood,
    title: vm.title || vm.head || vm.line || vm.text || '',
    barPct: vm.barPct ?? vm.pct ?? 0,
    pctText: vm.pctText || vm.pctLabel || '',
    leftText: String(vm.leftText || '').replace(/\b\d+[smh](?:\s+\d+[sm])?\b/g, '#'),
    timeMeta: vm.timeMeta || '',
    stepStrip: vm.stepStrip ? vm.stepStrip.map(s => `${s.state}:${s.label}`) : null,
    skills: (vm.skills || []).map(s => `${s.kind}:${s.label}`),
    actionLabel: vm.actionLabel || '',
    claudeBar: vm.claudeBar
      ? {
          isWorking: vm.claudeBar.isWorking,
          isProblem: vm.claudeBar.isProblem,
          title: vm.claudeBar.title,
          pct: vm.claudeBar.pct,
          pctText: vm.claudeBar.pctText,
          timeMeta: vm.claudeBar.timeMeta,
          status: vm.claudeBar.status,
          badge: vm.claudeBar.badge,
        }
      : null,
    agyDelegations: (vm.agyDelegations || []).map(d => ({
      id: d.id,
      isWorking: d.isWorking,
      isProblem: d.isProblem,
      title: d.title,
      pct: d.pct,
      pctText: d.pctText,
      timeMeta: d.timeMeta,
      status: d.status,
      badge: d.badge,
      convId: d.convId,
    })),
    isBig: Boolean(vm.isBig),
    badDetail: vm.badDetail || '',
    hiccupNote: vm.hiccupNote || '',
    thinking: vm.thinking || '',
    said: vm.said || '',
    liveBubble: vm.liveBubble?.text || '',
    summary: vm.summary || '',
    steps: (d?.steps || []).map(s => `${s.status}:${s.title || s.text}`),
    actions: (d?.actions || []).map(a => `${a.state}:${a.text}`),
    rendersCollapsed: Boolean(vm.renders?.collapsed),
    renders: (vm.renders?.items || []).map(r => `${r.id}:${r.status}:${r.pct}`),
    helpers: (vm.helpers?.items || []).map(h => `${h.id}:${h.status}:${h.pct}:${h.meta}`),
    lines: (vm.lines || []).map(l => String(l).replace(/\b\d+[smh](?:\s+\d+[sm])?\b/g, '#')),
    keyFiles: (vm.keyFiles || []).map(k => `${k.label}:${k.path}`),
  })
}

const lastFingerprints = new Map()
const recentSummaryCache = new Map()
// Tracks which chat tab the user currently has selected / visible in Antigravity
const visibleEmbedConvs = new Map() // convId -> { visibleAt, mountedAt }
const lastConvDbMtime = new Map() // convId -> latest .db / .db-wal mtimeMs
let convDbBaselineReady = false
let uiFocusedConv = { id: '', seq: 0, at: 0 }

function noteSelectedChat(cid, { isMount = false, isFocus = false, isVisible = false, at = Date.now() } = {}) {
  if (!cid || !/^[0-9a-f-]{8,}$/i.test(cid)) return
  if (!isUserConversation(appDataDir, cid)) return
  if (isVisible || isMount || isFocus) {
    const prev = visibleEmbedConvs.get(cid)
    visibleEmbedConvs.set(cid, {
      visibleAt: at,
      mountedAt: isMount || !prev ? at : prev.mountedAt,
    })
  }
  if ((isMount || isFocus) && (uiFocusedConv.id !== cid || at > uiFocusedConv.at)) {
    uiFocusedConv = { id: cid, seq: uiFocusedConv.seq + 1, at }
    recordUiFocus(cid, isMount ? 'mount' : 'focus', at)
  }
}

function syncDiskUiFocus() {
  const disk = readUiFocus()
  // Ignore any legacy 'hook' entries so background agent turns never hijack the selected chat
  if (disk && disk.id && disk.source !== 'hook' && disk.at > uiFocusedConv.at && isUserConversation(appDataDir, disk.id)) {
    uiFocusedConv = { id: disk.id, seq: uiFocusedConv.seq + 1, at: disk.at }
  }
}

// Detects when the user clicks/selects a conversation in Antigravity's left sidebar even when
// the chat is scrolled far down or idle (Antigravity touches conversations/<id>.db-wal on UI selection,
// while brain/<id>/.system_generated/logs/transcript.jsonl only updates during agent execution).
function detectSelectedChatFromConvDb() {
  const convDbDir = join(appDataDir, 'conversations')
  if (!existsSync(convDbDir)) return
  try {
    const currentMax = new Map()
    for (const fname of readdirSync(convDbDir)) {
      const m = fname.match(/^([0-9a-f-]{8,})\.(?:pb|db(?:-wal|-shm)?|json)$/i)
      if (!m) continue
      const cid = m[1]
      const mtimeMs = statSync(join(convDbDir, fname)).mtimeMs
      const prev = currentMax.get(cid) || 0
      if (mtimeMs > prev) currentMax.set(cid, mtimeMs)
    }
    if (!convDbBaselineReady) {
      for (const [cid, mtimeMs] of currentMax.entries()) {
        lastConvDbMtime.set(cid, mtimeMs)
      }
      convDbBaselineReady = true
      return
    }
    let newestUiTouch = null
    for (const [cid, mtimeMs] of currentMax.entries()) {
      const prevMtime = lastConvDbMtime.get(cid) || 0
      if (mtimeMs <= prevMtime) continue
      lastConvDbMtime.set(cid, mtimeMs)
      if (!isUserConversation(appDataDir, cid)) continue
      const convDir = join(appDataDir, 'brain', cid)
      const trPath = join(convDir, '.system_generated', 'logs', 'transcript.jsonl')
      let lastAgentWriteMs = existsSync(trPath) ? statSync(trPath).mtimeMs : 0
      const tasksDir = join(convDir, '.system_generated', 'tasks')
      if (existsSync(tasksDir)) {
        for (const tf of readdirSync(tasksDir)) {
          const tst = statSync(join(tasksDir, tf)).mtimeMs
          if (tst > lastAgentWriteMs) lastAgentWriteMs = tst
        }
      }
      // Pure UI selection/scroll writes to .db-wal without a simultaneous transcript/task write
      if (mtimeMs - lastAgentWriteMs > 2200) {
        if (!newestUiTouch || mtimeMs > newestUiTouch.mtimeMs) {
          newestUiTouch = { id: cid, mtimeMs }
        }
      }
    }
    if (newestUiTouch) {
      noteSelectedChat(newestUiTouch.id, { isFocus: true, at: Math.round(newestUiTouch.mtimeMs) })
    }
  } catch {
    // ignore transient file lock
  }
}

function syncConversationCard(cid, { publishIde = true } = {}) {
  if (!cid || cid === 'default') return null
  const { state, id } = loadConvState(cid)
  syncFromAntigravity(state, { appDataDir, conversationId: id })
  const now = Date.now()
  if (publishIde && (state.activity?.isWorking || backgroundNowFromState(state, now).any)) {
    publishAntigravityIdeLive(state, { appDataDir, conversationId: id, now })
  }
  const vm = buildViewModel(state, now)
  const fp = vmFingerprint(vm)
  const cardPath = join(appDataDir, 'brain', id, 'progress-card.html')
  if (lastFingerprints.get(id) !== fp || !existsSync(cardPath)) {
    lastFingerprints.set(id, fp)
    saveConvState(state, id)
    try {
      mkdirSync(join(appDataDir, 'brain', id), { recursive: true })
      writeFileSync(cardPath, renderCardHtml(vm, { sidecarUrl: getSidecarUrl(), conversationId: id }), 'utf-8')
    } catch {
      // ignore transient write lock
    }
  }
  const lastRowTitle = state.rows?.length ? state.rows[state.rows.length - 1]?.title : ''
  const rawTitle = state.plan?.project || lastRowTitle || vm.title || vm.head || vm.line || id.slice(0, 8)
  const cleanTitle = String(rawTitle).replace(/\s*·\s*step\s+\d+\s+of\s+\d+$/i, '').trim()
  recentSummaryCache.set(id, {
    id,
    title: cleanTitle.length > 28 ? `${cleanTitle.slice(0, 27)}…` : cleanTitle,
    mode: vm.mode,
    pct: vm.pctText || vm.leftText || vm.pctLabel || '',
    at: now,
  })
  return { state, id, vm }
}

function listRecentConversations(activeConvId = '') {
  const brainDir = join(appDataDir, 'brain')
  if (!existsSync(brainDir)) return []
  const cutoff = Date.now() - 2 * 60 * 60 * 1000
  const items = []
  try {
    for (const name of readdirSync(brainDir)) {
      if (!/^[0-9a-f-]{8,}$/i.test(name)) continue
      if (!isUserConversation(appDataDir, name)) continue
      const tr = join(brainDir, name, '.system_generated', 'logs', 'transcript.jsonl')
      if (!existsSync(tr)) continue
      const mtimeMs = statSync(tr).mtimeMs
      if (mtimeMs < cutoff && name !== uiFocusedConv.id && name !== activeConvId) continue
      if (!recentSummaryCache.has(name)) {
        syncConversationCard(name)
      }
      const cached = recentSummaryCache.get(name)
      items.push({
        id: name,
        mtimeMs,
        title: cached?.title || name.slice(0, 8),
        mode: cached?.mode || 'idle',
        pct: cached?.pct || '',
      })
    }
  } catch {
    // ignore
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs)
  return items.slice(0, 6).map(({ id, title, mode, pct }) => ({ id, title, mode, pct }))
}

let lastPeerLiveSig = ''

function readPeerLiveSig() {
  const dir = join(homedir(), '.claude')
  const files = ['claude-bridge-live.json', 'claude-session-live.json', 'antigravity-live.json']
  return files
    .map(f => {
      const p = join(dir, f)
      if (!existsSync(p)) return '0'
      try {
        return String(Math.round(statSync(p).mtimeMs))
      } catch {
        return '0'
      }
    })
    .join(':')
}

function syncActiveConversations() {
  const brainDir = join(appDataDir, 'brain')
  if (!existsSync(brainDir)) return
  const cutoff = Date.now() - 60 * 60 * 1000
  const peerSig = readPeerLiveSig()
  const peerChanged = peerSig !== lastPeerLiveSig
  lastPeerLiveSig = peerSig
  const syncedIds = new Set()
  try {
    for (const name of readdirSync(brainDir)) {
      if (!/^[0-9a-f-]{8,}$/i.test(name)) continue
      const convDir = join(brainDir, name)
      const tr = join(convDir, '.system_generated', 'logs', 'transcript.jsonl')
      if (!existsSync(tr)) continue
      let touchedAt = statSync(tr).mtimeMs
      if (touchedAt < cutoff) {
        const tasksDir = join(convDir, '.system_generated', 'tasks')
        if (existsSync(tasksDir)) {
          for (const tf of readdirSync(tasksDir)) {
            const tst = statSync(join(tasksDir, tf)).mtimeMs
            if (tst > touchedAt) touchedAt = tst
          }
        }
      }
      if (touchedAt < cutoff) {
        const subsDir = join(convDir, '.system_generated', 'subagents')
        if (existsSync(subsDir)) {
          for (const sf of readdirSync(subsDir)) {
            if (!sf.endsWith('.json')) continue
            const sid = sf.replace(/\.json$/i, '')
            const sTr = join(brainDir, sid, '.system_generated', 'logs', 'transcript.jsonl')
            if (existsSync(sTr)) {
              const sm = statSync(sTr).mtimeMs
              if (sm > touchedAt) touchedAt = sm
            }
          }
        }
      }
      if (touchedAt >= cutoff) {
        syncedIds.add(name)
        syncConversationCard(name)
      }
    }
    if (peerChanged) {
      const focusId = uiFocusedConv.id && uiFocusedConv.id !== 'default' ? uiFocusedConv.id : ''
      if (focusId && !syncedIds.has(focusId)) {
        syncConversationCard(focusId)
      }
    }
  } catch {
    // ignore scan errors
  }
}

const app = new SidecarApp()

app.page('/', () => {
  const html = readFileSync(join(__dirname, 'index.html'), 'utf-8')
  let cssV = '0.31.0'
  let jsV = '0.31.0'
  try { cssV = String(Math.round(statSync(join(__dirname, 'styles.css')).mtimeMs)) } catch {}
  try { jsV = String(Math.round(statSync(join(__dirname, 'app.js')).mtimeMs)) } catch {}
  return html
    .replace(/href="styles\.css(?:\?[^"]*)?"/, `href="styles.css?v=${cssV}"`)
    .replace(/src="app\.js(?:\?[^"]*)?"/, `src="app.js?v=${jsV}"`)
})
app.api('/styles.css', serveStatic('styles.css', 'text/css'), 'GET')
app.api('/app.js', serveStatic('app.js', 'application/javascript'), 'GET')

function pickBestAutoConversationId() {
  syncActiveConversations()
  const brainDir = join(appDataDir, 'brain')
  if (!existsSync(brainDir)) return resolveActiveConversationId('')
  const candidates = []
  try {
    for (const name of readdirSync(brainDir)) {
      if (!/^[0-9a-f-]{8,}$/i.test(name)) continue
      if (!isUserConversation(appDataDir, name)) continue
      const convDir = join(brainDir, name)
      const tr = join(convDir, '.system_generated', 'logs', 'transcript.jsonl')
      if (!existsSync(tr)) continue
      const touchedMs = statSync(tr).mtimeMs
      candidates.push({ id: name, touchedMs })
    }
  } catch {
    return resolveActiveConversationId('')
  }
  if (!candidates.length) return 'default'
  candidates.sort((a, b) => b.touchedMs - a.touchedMs)
  return candidates[0].id
}

function pickSelectedConversationId() {
  syncDiskUiFocus()
  const now = Date.now()
  // Clean up embed visibility heartbeats older than 4.5s (unmounted/hidden chat tabs)
  const visibleNow = []
  for (const [cid, info] of visibleEmbedConvs.entries()) {
    if (now - info.visibleAt <= 4500 && isUserConversation(appDataDir, cid)) {
      visibleNow.push({ id: cid, ...info })
    } else {
      visibleEmbedConvs.delete(cid)
    }
  }
  if (visibleNow.length === 1) {
    return visibleNow[0].id
  }
  if (visibleNow.length > 1) {
    if (uiFocusedConv.id && visibleNow.some(v => v.id === uiFocusedConv.id)) {
      return uiFocusedConv.id
    }
    visibleNow.sort((a, b) => b.mountedAt - a.mountedAt || b.visibleAt - a.visibleAt)
    return visibleNow[0].id
  }
  if (uiFocusedConv.id && isUserConversation(appDataDir, uiFocusedConv.id)) {
    return uiFocusedConv.id
  }
  if (app.config?.conversationId && /^[0-9a-f-]{8,}$/i.test(app.config.conversationId)) {
    return app.config.conversationId
  }
  return pickBestAutoConversationId()
}

app.api(
  '/api/focus',
  data => {
    const body = data && typeof data === 'object' ? data : {}
    const cid = String(body.conversationId || body.cid || '').trim()
    if (cid && /^[0-9a-f-]{8,}$/i.test(cid)) {
      if (!body.initial || !uiFocusedConv.id) {
        noteSelectedChat(cid, { isFocus: true })
      }
    }
    return jsonResponse({
      ok: true,
      focusedChatId: uiFocusedConv.id,
      focusSeq: uiFocusedConv.seq,
    })
  },
  'POST',
)

app.api(
  '/api/state',
  data => {
    const convParam = data?.cid || data?.conversationId || ''
    const isEmbed = data?.embed === '1' || data?.embed === 1
    const isHost = data?.host === '1' || data?.host === 1
    const isMount = data?.mount === '1' || data?.mount === 1
    const isFocus = data?.focus === '1' || data?.focus === 1
    const isVisible = data?.visible === '1' || data?.visible === 1
    if (isEmbed && convParam) {
      noteSelectedChat(convParam, { isMount, isFocus, isVisible })
    } else if (isHost && convParam && (isMount || isFocus || isVisible)) {
      noteSelectedChat(convParam, { isMount, isFocus, isVisible })
    } else {
      syncDiskUiFocus()
    }
    const convId = convParam ? resolveActiveConversationId(convParam) : pickSelectedConversationId()
    const synced = syncConversationCard(convId)
    const otherActiveChats = [...recentSummaryCache.values()]
      .filter(c => c.id !== convId && (c.mode === 'live' || c.mode === 'background') && Date.now() - (c.at || 0) < 120000)
      .slice(0, 3)
      .map(({ id, title, mode, pct }) => ({ id, title, mode, pct }))
    const focusMeta = {
      uiVersion: '1.0.0',
      focusedChatId: uiFocusedConv.id || convId,
      focusSeq: uiFocusedConv.seq,
      otherActiveChats,
    }
    if (synced) {
      return jsonResponse({
        conversationId: synced.id,
        viewModel: synced.vm,
        ...focusMeta,
      })
    }
    const { state, id } = loadConvState(convId)
    const vm = buildViewModel(state, Date.now())
    return jsonResponse({
      conversationId: id,
      viewModel: vm,
      ...focusMeta,
    })
  },
  'GET',
)

app.api(
  '/api/action',
  data => {
    const body = data && typeof data === 'object' ? data : {}
    const convId = resolveActiveConversationId(body.conversationId || '')
    const { state, id } = loadConvState(convId)
    setLang(state.lang === 'fr' || state.lang === 'ja' ? state.lang : 'en')

    let toast = ''
    const action = body.action || ''

    if (action === 'toggleExpand') {
      state.expanded = !state.expanded
    } else if (action === 'toggleReview') {
      state.reviewOpen = !state.reviewOpen
    } else if (action === 'hideReview') {
      state.reviewHidden = true
      state.reviewOpen = false
      state.outputsOpen = false
    } else if (action === 'showReview') {
      state.reviewHidden = false
    } else if (action === 'toggleOutputs') {
      state.outputsOpen = !state.outputsOpen
    } else if (action === 'focusAgent') {
      const aid = String(body.agentId || '')
      state.focus = state.focus === aid ? undefined : aid
    } else if (action === 'unpinFile') {
      const p = String(body.path || '')
      unpinFileInState(state, p, Date.now())
      toast = T('Removed from list')
    } else if (action === 'clearFiles') {
      unpinFileInState(state, '*', Date.now())
      toast = T('Cleared pinned files')
    } else if (action === 'openFile' || action === 'openFolder' || action === 'runScript') {
      const p = String(body.path || '')
      const folderOnly = action === 'openFolder'
      const res = openFileOrFolder(p, folderOnly)
      if (res.missing) {
        unpinFileInState(state, p, Date.now())
        toast = T(`⚠ File moved or deleted: ${p.split(/[\\/]/).pop()}`)
      } else if (res.ok) {
        toast = T(
          folderOnly
            ? '📂 Opened folder'
            : action === 'runScript'
              ? `▶ Launched ${p.split(/[\\/]/).pop()}`
              : `📂 Opened ${p.split(/[\\/]/).pop()}`,
        )
      }
    }

    syncFromAntigravity(state, { appDataDir, conversationId: id })
    saveConvState(state, id)
    const vm = buildViewModel(state, Date.now())
    lastFingerprints.set(id, vmFingerprint(vm))
    try {
      const cardPath = join(appDataDir, 'brain', id, 'progress-card.html')
      writeFileSync(cardPath, renderCardHtml(vm, { sidecarUrl: getSidecarUrl(), conversationId: id }), 'utf-8')
    } catch {
      // ignore
    }
    return jsonResponse({
      ok: true,
      conversationId: id,
      toast,
      viewModel: vm,
    })
  },
  'POST',
)

function refreshAllExistingCardPorts() {
  const currentUrl = getSidecarUrl()
  if (!currentUrl) return
  const brainDir = join(appDataDir, 'brain')
  if (!existsSync(brainDir)) return
  try {
    for (const name of readdirSync(brainDir)) {
      if (!/^[0-9a-f-]{8,}$/i.test(name)) continue
      const cardPath = join(brainDir, name, 'progress-card.html')
      if (!existsSync(cardPath)) continue
      const html = readFileSync(cardPath, 'utf-8')
      const updated = html.replace(/const SIDECAR_URL = "[^"]*";/, `const SIDECAR_URL = ${JSON.stringify(currentUrl)};`)
      if (updated !== html) {
        writeFileSync(cardPath, updated, 'utf-8')
      }
    }
  } catch {
    // ignore startup card port refresh errors
  }
}

refreshAllExistingCardPorts()
syncActiveConversations()
setInterval(() => {
  syncActiveConversations()
}, 2000)

app.run()
