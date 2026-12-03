let currentVm = null
let otherActiveChats = []
let activeTab = 'overview' // 'overview' | 'team' | 'files' | 'activity'
let teamFilter = 'all' // 'all' | 'running' | 'done'
let activityFilter = 'all' // 'all' | 'edit' | 'command' | 'error'
const initialParams = new URLSearchParams(window.location.search)

// Host-bound conversation ID injected by Antigravity for this conversation's sidecar pane
function getHostConvId() {
  return window.sidecar?.conversationId || initialParams.get('conversationId') || ''
}

let lastHostConvId = getHostConvId()
let resolvedConvId = lastHostConvId || ''
let toastTimer = null
let activeUiVersion = ''
const pendingDismissed = new Map()
let pendingClearedUntil = 0

function normKey(p) {
  return String(p ?? '')
    .trim()
    .replace(/\//g, '\\')
    .replace(/\\+$/, '')
    .toLowerCase()
}

function upgradeLegacyVm(v) {
  if (!v || typeof v !== 'object') return v
  const flat = s => (typeof s === 'string' ? s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() : s)
  for (const k of ['title', 'head', 'line', 'status', 'summary', 'bgLine']) {
    if (v[k]) v[k] = flat(v[k])
  }
  if (typeof v.mascotSvg === 'string') v.mascotSvg = v.mascotSvg.replace(/viewBox="0 0 28 22"/g, 'viewBox="0 0 28 18"')
  if (v.claudeBar && typeof v.claudeBar.mascotSvg === 'string') {
    v.claudeBar.mascotSvg = v.claudeBar.mascotSvg.replace(/viewBox="0 0 28 22"/g, 'viewBox="0 0 28 18"')
  }
  return v
}

function applyOptimisticDismissals(vm) {
  if (!vm) return vm
  const now = Date.now()
  for (const [k, exp] of pendingDismissed.entries()) {
    if (now > exp) pendingDismissed.delete(k)
  }
  if (now < pendingClearedUntil) {
    vm.keyFiles = []
  } else if (pendingDismissed.size > 0 && Array.isArray(vm.keyFiles)) {
    vm.keyFiles = vm.keyFiles.filter(f => !pendingDismissed.has(normKey(f.path)))
  }
  if (pendingDismissed.size > 0 && vm.outputsView && Array.isArray(vm.outputsView.items)) {
    vm.outputsView.items = vm.outputsView.items.filter(o => !pendingDismissed.has(normKey(o.path)))
  }
  return vm
}

const ICON_OPEN =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V10"/><path d="M9.5 2H14v4.5"/><path d="M14 2 7.5 8.5"/></svg>'
const ICON_FOLDER =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.8h4.5A1.5 1.5 0 0 1 14 6.3v5.7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12V4.5Z"/></svg>'
const ICON_COPY =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>'
const ICON_CHECK =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8.5 3.2 3.2L13 4.8"/></svg>'
const ICON_CLOSE =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>'

async function notifyHostFocus(cid, initial = false) {
  if (!cid) return
  try {
    const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : window.fetch.bind(window)
    await fetcher('/api/focus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: cid, initial }),
    })
  } catch {
    // ignore
  }
}

if (lastHostConvId && !document.hidden) {
  notifyHostFocus(lastHostConvId, true)
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function showToast(msg) {
  if (!msg) return
  const el = document.getElementById('toast-bar')
  if (!el) return
  el.textContent = msg
  el.hidden = false
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    el.hidden = true
  }, 2600)
}

async function copyText(text, label, btnEl) {
  const strVal = String(text ?? '')
  let copied = false
  try {
    await navigator.clipboard.writeText(strVal)
    copied = true
  } catch {
    // Fall through if clipboard API is blocked in host iframe
  }
  if (!copied) {
    try {
      const ta = document.createElement('textarea')
      ta.value = strVal
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    } catch {
      // ignore
    }
  }
  if (btnEl && btnEl.classList.contains('pt-icon-btn')) {
    const prevHtml = btnEl.innerHTML
    btnEl.classList.add('is-copied')
    btnEl.innerHTML = ICON_CHECK
    setTimeout(() => {
      btnEl.classList.remove('is-copied')
      btnEl.innerHTML = prevHtml
    }, 1400)
  }
  showToast(label || '✔ Copied path')
}

async function sendAction(action, extra = {}) {
  if (action === 'unpinFile' && extra.path) {
    pendingDismissed.set(normKey(extra.path), Date.now() + 5000)
    if (currentVm) {
      applyOptimisticDismissals(currentVm)
      render(currentVm, { immediate: true })
    }
  } else if (action === 'clearFiles') {
    pendingClearedUntil = Date.now() + 5000
    if (currentVm) {
      currentVm.keyFiles = []
      render(currentVm, { immediate: true })
    }
  }

  const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : window.fetch.bind(window)
  try {
    const res = await fetcher('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: getHostConvId() || resolvedConvId || '',
        action,
        ...extra,
      }),
    })
    if (!res.ok) return
    const data = await res.json()
    if (data.conversationId) resolvedConvId = data.conversationId
    if (data.toast) showToast(data.toast)
    if (data.viewModel) {
      currentVm = applyOptimisticDismissals(upgradeLegacyVm(data.viewModel))
      render(currentVm, { immediate: true })
    }
  } catch {
    // ignore transient poll error
  }
}

function renderKeyFiles(vm) {
  const kf = vm.keyFiles || []
  if (!kf.length) return ''
  const openLbl = vm.labels?.open || 'Open'
  const folderLbl = vm.labels?.folder || 'Show in Explorer'
  const copyPathLbl = vm.labels?.copyPath || 'Copy path'
  return `
    <div class="pt-section">
      <div class="pt-files-header">
        <span class="pt-files-heading">Pinned files · ${kf.length}</span>
        <button type="button" class="pt-link-btn" data-act="clearFiles" title="Clear all pinned files">Clear all</button>
      </div>
      <div class="pt-file-list">
        ${kf
          .map(f => {
            const title = f.title || String(f.label || '').replace(/^(?:📁|⭐)\s*/, '') || f.fileName || f.path
            const sub = f.tailPath || f.shortPath || f.path
            const badge = f.badge || (f.isDir ? 'DIR' : 'FILE')
            const kind = f.kind || (f.isDir ? 'folder' : 'file')
            const primaryAct = f.isDir ? 'openFolder' : 'openFile'
            const primaryTip = f.isDir ? `${folderLbl}: ${f.path}` : `${openLbl}: ${f.path}`
            return `
          <div class="pt-file-card">
            <span class="pt-file-badge is-${esc(kind)}">${esc(badge)}</span>
            <button type="button" class="pt-file-main" data-act="${primaryAct}" data-path="${esc(f.path)}" title="${esc(primaryTip)}">
              <span class="pt-file-title">${esc(title)}</span>
              <span class="pt-file-sub">${esc(sub)}</span>
            </button>
            <div class="pt-file-actions">
              <button type="button" class="pt-icon-btn" data-act="${primaryAct}" data-path="${esc(f.path)}" title="${esc(f.isDir ? 'Open folder' : openLbl)}">${f.isDir ? ICON_FOLDER : ICON_OPEN}</button>
              ${!f.isDir ? `<button type="button" class="pt-icon-btn" data-act="openFolder" data-path="${esc(f.path)}" title="Show in Explorer">${ICON_FOLDER}</button>` : ''}
              <button type="button" class="pt-icon-btn" data-copy="${esc(f.path)}" title="${esc(copyPathLbl)}">${ICON_COPY}</button>
              <button type="button" class="pt-icon-btn pt-icon-close" data-act="unpinFile" data-path="${esc(f.path)}" title="Remove from list">${ICON_CLOSE}</button>
            </div>
          </div>
        `
          })
          .join('')}
      </div>
    </div>
  `
}

function renderTelemetryBar(vm) {
  const t = vm.telemetry
  if (!t) return ''
  const pills = [
    t.model ? `<span class="pt-meta-pill is-model">✦ ${esc(t.model)}</span>` : '',
    t.contextText
      ? `<span class="pt-meta-pill${t.contextWarn === 'high' ? ' is-bad' : t.contextWarn === 'warn' ? ' is-warn' : ''}">${esc(t.contextText)}</span>`
      : '',
    t.cacheText ? `<span class="pt-meta-pill">${esc(t.cacheText)}</span>` : '',
    t.callsText ? `<span class="pt-meta-pill">${esc(t.callsText)}</span>` : '',
  ].filter(Boolean)
  if (!pills.length) return ''
  return `<div class="pt-meta-strip">${pills.join('')}</div>`
}

function renderSegmentedSteps(vm) {
  const seg = vm.stepSegments
  if (!seg || !seg.items || !seg.items.length) return renderStepStrip(vm)
  return `
    <div class="pt-seg-wrap">
      <div class="pt-seg-bar">
        ${seg.items.map(s => `<span class="pt-seg-cell is-${esc(s.status)}" title="${esc(s.title)}"></span>`).join('')}
      </div>
      <span class="pt-seg-label">${esc(seg.countText)}</span>
    </div>
  `
}

function renderTabsBar(vm) {
  const teamCount = vm.helpers?.items?.length || 0
  const teamRunning = (vm.helpers?.items || []).filter(i => i.status === 'running').length
  const filesCount = (vm.keyFiles?.length || 0) + (vm.allOutputs?.items?.length || 0)
  const actCount = vm.activityFeed?.length || 0
  if (teamCount === 0 && filesCount === 0 && actCount === 0) return ''
  const isFr = vm.lang === 'fr'
  const tabs = [
    { id: 'overview', label: isFr ? 'Vue' : 'Overview', badge: '' },
    ...(teamCount > 0 ? [{ id: 'team', label: isFr ? 'Équipe' : 'Team', badge: teamRunning > 0 ? `${teamRunning}/${teamCount}` : String(teamCount), hot: teamRunning > 0 }] : []),
    ...(filesCount > 0 ? [{ id: 'files', label: isFr ? 'Fichiers' : 'Files', badge: String(filesCount) }] : []),
    ...(actCount > 0 ? [{ id: 'activity', label: isFr ? 'Activité' : 'Activity', badge: String(actCount) }] : []),
  ]
  if (tabs.length <= 1) return ''
  if (!tabs.some(t => t.id === activeTab)) activeTab = 'overview'
  return `
    <div class="pt-tabs-bar" role="tablist">
      ${tabs
        .map(
          t => `<button type="button" role="tab" class="pt-tab-btn${activeTab === t.id ? ' is-active' : ''}${t.hot ? ' is-hot' : ''}" data-tab="${esc(t.id)}">${esc(t.label)}${t.badge ? `<span class="pt-tab-badge">${esc(t.badge)}</span>` : ''}</button>`,
        )
        .join('')}
    </div>
  `
}

function renderActivityTab(vm) {
  const feed = vm.activityFeed || []
  const isFr = vm.lang === 'fr'
  const filters = [
    { id: 'all', label: isFr ? 'Tout' : 'All' },
    { id: 'edit', label: isFr ? 'Éditions' : 'Edits' },
    { id: 'command', label: isFr ? 'Commandes' : 'Commands' },
    { id: 'error', label: isFr ? 'Erreurs' : 'Errors' },
  ]
  const filtered = feed.filter(item => {
    if (activityFilter === 'all') return true
    if (activityFilter === 'error') return item.state === 'error'
    return item.kind === activityFilter
  })
  return `
    <div class="pt-section">
      <div class="pt-filter-row">
        ${filters
          .map(f => `<button type="button" class="pt-filter-pill${activityFilter === f.id ? ' is-active' : ''}" data-actfilter="${esc(f.id)}">${esc(f.label)}</button>`)
          .join('')}
      </div>
      <div class="pt-feed-list">
        ${
          filtered.length
            ? filtered
                .map(
                  it => `
          <div class="pt-feed-row${it.state === 'error' ? ' is-bad' : ''}">
            <span class="pt-feed-dot">${it.state === 'error' ? '✖' : it.state === 'running' ? '●' : '✔'}</span>
            ${it.agentLabel ? `<span class="pt-helper-badge">${esc(it.agentLabel)}</span>` : ''}
            <span class="pt-one-line pt-feed-text" title="${esc(`${it.action}${it.detail ? `: ${it.detail}` : ''}`)}"><strong>${esc(it.action)}</strong>${it.detail ? ` · ${esc(it.detail)}` : ''}</span>
            <span class="pt-dim pt-feed-age">${esc(it.ageText)}</span>
          </div>`,
                )
                .join('')
            : `<div class="pt-dim">${esc(isFr ? 'Aucune action dans ce filtre.' : 'No actions in this filter.')}</div>`
        }
      </div>
    </div>
  `
}

function renderOtherChatsRadar(vm) {
  if (!otherActiveChats.length) return ''
  const isFr = vm.lang === 'fr'
  return `
    <div class="pt-radar-strip">
      <span class="pt-radar-label">📡 ${esc(isFr ? 'Actif ailleurs' : 'Active elsewhere')}:</span>
      ${otherActiveChats
        .map(c => `<span class="pt-radar-chip" title="${esc(c.title)}">● ${esc(c.title)}${c.pct ? ` (${esc(c.pct)})` : ''}</span>`)
        .join('')}
    </div>
  `
}

function renderSkills(vm) {
  const list = Array.isArray(vm.skills) ? vm.skills : []
  if (!list.length) return ''
  return `<div class="pt-skills-strip">${list
    .map(
      s =>
        `<span class="pt-skill-pill is-${esc(s.kind || 'skill')}" title="${esc(s.label)}">${esc(s.icon || (s.kind === 'command' ? '⚡' : '🧩'))} ${esc(s.label)}</span>`,
    )
    .join('')}</div>`
}

function renderHelpers(vm, { previewLimit = 0, showFilter = false } = {}) {
  const h = vm.helpers
  if (!h || !h.items || !h.items.length) return ''
  const title = vm.labels?.helpers || 'Helpers'
  const isFr = vm.lang === 'fr'
  let items = h.items
  if (showFilter && teamFilter !== 'all') {
    items = items.filter(it => (teamFilter === 'running' ? it.status === 'running' : it.status !== 'running'))
  }
  const hiddenCount = previewLimit > 0 && items.length > previewLimit ? items.length - previewLimit : 0
  if (previewLimit > 0) {
    const runningFirst = [...items].sort((a, b) => (a.status === 'running' ? -1 : 1) - (b.status === 'running' ? -1 : 1))
    items = runningFirst.slice(0, previewLimit)
  }
  const filterHtml = showFilter
    ? `<div class="pt-filter-row">
        <button type="button" class="pt-filter-pill${teamFilter === 'all' ? ' is-active' : ''}" data-teamfilter="all">${esc(isFr ? 'Tous' : 'All')} (${h.items.length})</button>
        <button type="button" class="pt-filter-pill${teamFilter === 'running' ? ' is-active' : ''}" data-teamfilter="running">${esc(isFr ? 'Actifs' : 'Active')} (${h.items.filter(x => x.status === 'running').length})</button>
        <button type="button" class="pt-filter-pill${teamFilter === 'done' ? ' is-active' : ''}" data-teamfilter="done">${esc(isFr ? 'Terminés' : 'Done')} (${h.items.filter(x => x.status !== 'running').length})</button>
      </div>`
    : ''
  return `
    <div class="pt-section">
      <div class="pt-section-header">
        <span class="pt-section-title">${esc(title)}</span>
        <span class="pt-dim">${esc(h.headerCount)}</span>
      </div>
      ${filterHtml}
      ${items
        .map(it => {
          const pad = !previewLimit && it.depth > 1 ? Math.min(28, (it.depth - 1) * 12) : 0
          return `
        <div class="pt-helper-row${it.status === 'running' ? ' is-running' : ''}"${pad ? ` style="padding-left:${pad}px"` : ''}>
          ${!vm.isCompact ? `<span class="pt-mascot" role="img" aria-label="${esc(it.mascotAlt)}">${it.mascotSvg}</span>` : ''}
          ${!vm.isCompact ? `<span class="pt-bar" role="img" aria-label="${it.pct}%">${it.miniBarSvg}</span>` : ''}
          ${it.typeBadge ? `<span class="pt-helper-badge">${esc(it.typeBadge)}</span>` : ''}
          <button class="pt-btn pt-helper-btn" data-act="focusAgent" data-agent="${esc(it.id)}" title="${esc(it.buttonText)}">${esc(it.buttonText)}</button>
        </div>
      `
        })
        .join('')}
      ${
        hiddenCount > 0
          ? `<button type="button" class="pt-link-btn" data-tab="team">+ ${hiddenCount} ${esc(isFr ? 'autres sous-agents · Voir l’équipe →' : 'more subagents · View team →')}</button>`
          : ''
      }
      ${
        h.selected
          ? `
        <div class="pt-helper-detail">
          <div style="font-weight:600;font-size:12px">${esc(h.selected.summary)}</div>
          ${h.selected.entries
            .map(
              e => `
            <div class="${e.state === 'error' ? 'pt-bad' : 'pt-dim'}">${esc(e.text)}</div>
          `,
            )
            .join('')}
        </div>
      `
          : ''
      }
    </div>
  `
}

function renderRenders(vm) {
  const r = vm.renders
  if (!r || !r.items || !r.items.length) return ''
  if (r.collapsed && !vm.expanded && r.summaryText) {
    return `
    <div class="pt-section">
      <div class="pt-one-line pt-good" title="${esc(r.summaryText)}">${esc(r.summaryText)}</div>
    </div>
  `
  }
  const title = vm.labels?.renders || 'Renders'
  return `
    <div class="pt-section">
      <div class="pt-section-header">
        <span class="pt-section-title">${esc(title)}</span>
        <span class="pt-dim">${esc(r.runningCount)}</span>
      </div>
      ${r.items
        .map(
          it => `
        <div class="pt-helper-row">
          ${!vm.isCompact ? `<span class="pt-bar" role="img" aria-label="${it.pct}%">${it.miniBarSvg}</span>` : ''}
          <span class="pt-one-line ${it.status === 'failed' ? 'pt-bad' : it.status === 'done' ? 'pt-good' : 'pt-dim'}" title="${esc(it.text)}">${esc(it.text)}</span>
        </div>
      `,
        )
        .join('')}
    </div>
  `
}

function renderStepStrip(vm) {
  if (!vm.stepStrip || !vm.stepStrip.length || vm.expanded) return ''
  return `<div class="pt-step-strip">${vm.stepStrip
    .map(s => `<span class="pt-step-pill is-${esc(s.state)}" title="${esc(s.label)}">${esc(s.label)}</span>`)
    .join('')}</div>`
}

function renderClaudeBar(vm) {
  const cb = vm.claudeBar
  if (!cb) return ''
  return `
    <div class="pt-peer-card${cb.isProblem ? ' is-bad' : ''}">
      <div class="pt-peer-head">
        ${!vm.isCompact && cb.mascotSvg ? `<span class="pt-mascot" role="img" aria-label="${esc(cb.mascotAlt)}">${cb.mascotSvg}</span>` : ''}
        <span class="pt-peer-title" title="${esc(cb.title)}">${esc(cb.title)}</span>
        ${cb.badge ? `<span class="pt-peer-badge" title="${esc(cb.badge)}">${esc(cb.badge)}</span>` : ''}
      </div>
      <div class="pt-peer-bar-row">
        ${!vm.isCompact && cb.barSvg ? `<div class="pt-peer-bar" role="img" aria-label="${esc(cb.pctText)}">${cb.barSvg}</div>` : ''}
        <span class="pt-peer-pct">${esc(cb.pctText)}</span>
        ${cb.timeMeta ? `<span class="pt-time-meta">${esc(cb.timeMeta)}</span>` : ''}
      </div>
      ${cb.status ? `<div class="pt-peer-status" title="${esc(cb.status)}">${esc(cb.status)}</div>` : ''}
    </div>
  `
}

function renderAgyDelegations(vm) {
  const list = Array.isArray(vm.agyDelegations) ? vm.agyDelegations : []
  if (!list.length) return ''
  return list
    .map(d => {
      const convUri = d.convId ? `conversation://${d.convId}` : ''
      return `
    <div class="pt-peer-card is-agy${d.isProblem ? ' is-bad' : ''}">
      <div class="pt-peer-head">
        ${!vm.isCompact && d.mascotSvg ? `<span class="pt-mascot" role="img" aria-label="${esc(d.mascotAlt)}">${d.mascotSvg}</span>` : ''}
        <span class="pt-peer-title" title="${esc(d.title)}">${esc(d.title)}</span>
        ${d.badge ? `<span class="pt-peer-badge">${esc(d.badge)}</span>` : ''}
        ${d.monitorPath ? `<button type="button" class="pt-peer-btn" data-act="openFile" data-path="${esc(d.monitorPath)}" title="${esc(d.monitorPath)}">Monitor</button>` : ''}
        ${convUri ? `<button type="button" class="pt-peer-btn" data-copy="${esc(convUri)}" title="Copy ${esc(convUri)}">Chat ID</button>` : ''}
      </div>
      <div class="pt-peer-bar-row">
        ${!vm.isCompact && d.barSvg ? `<div class="pt-peer-bar" role="img" aria-label="${esc(d.pctText)}">${d.barSvg}</div>` : ''}
        <span class="pt-peer-pct">${esc(d.pctText)}</span>
        ${d.timeMeta ? `<span class="pt-time-meta">${esc(d.timeMeta)}</span>` : ''}
      </div>
      ${d.status ? `<div class="pt-peer-status" title="${esc(d.status)}">${esc(d.status)}</div>` : ''}
    </div>
  `
    })
    .join('')
}

function renderPeerBars(vm) {
  return `${renderClaudeBar(vm)}${renderAgyDelegations(vm)}`
}

function renderOutputs(vm) {
  const ov = vm.outputsView
  if (!ov || !ov.items || !ov.items.length) return ''
  const openLbl = vm.labels?.open || 'Open'
  const copyPathLbl = vm.labels?.copyPath || 'Copy path'
  return `
    <div class="pt-section">
      <div class="pt-files-header">
        <span class="pt-files-heading">${esc(ov.heading)} · ${ov.items.length}</span>
      </div>
      <div class="pt-file-list">
        ${ov.items
          .map(o => {
            const badge = o.badge || 'FILE'
            const kind = o.badgeKind || o.kind || 'file'
            const sub = o.tailPath || o.meta || o.path
            return `
          <div class="pt-file-card">
            <span class="pt-file-badge is-${esc(kind)}">${esc(badge)}</span>
            <button type="button" class="pt-file-main" data-act="openFile" data-path="${esc(o.path)}" title="${esc(`${openLbl}: ${o.path}`)}">
              <span class="pt-file-title">${esc(o.name)}${o.editedTag ? `<span class="pt-dim">${esc(o.editedTag)}</span>` : ''}</span>
              <span class="pt-file-sub">${esc(sub)}</span>
            </button>
            <div class="pt-file-actions">
              <button type="button" class="pt-icon-btn" data-act="openFile" data-path="${esc(o.path)}" title="${esc(openLbl)}">${ICON_OPEN}</button>
              <button type="button" class="pt-icon-btn" data-act="openFolder" data-path="${esc(o.path)}" title="Show in Explorer">${ICON_FOLDER}</button>
              <button type="button" class="pt-icon-btn" data-copy="${esc(o.path)}" title="${esc(copyPathLbl)}">${ICON_COPY}</button>
              <button type="button" class="pt-icon-btn pt-icon-close" data-act="unpinFile" data-path="${esc(o.path)}" title="Remove from list">${ICON_CLOSE}</button>
            </div>
          </div>
        `
          })
          .join('')}
      </div>
    </div>
  `
}

function renderDetails(vm) {
  const d = vm.details
  if (!d) return ''
  const openLbl = vm.labels?.open || 'Open'
  const folderLbl = vm.labels?.folder || 'Folder'
  const collapseAct = vm.mode === 'review' ? 'toggleReview' : 'toggleExpand'
  const collapseLbl = vm.labels?.collapseBottom || '▴ Hide details'
  return `
    <div class="pt-section">
      ${d.stepsHeading ? `<div class="pt-dim" style="font-weight:600">${esc(d.stepsHeading)}</div>` : ''}
      ${(d.steps || [])
        .map(s => {
          const cls = s.status === 'completed' ? 'done' : s.status === 'in_progress' ? 'active' : 'pending'
          const sumHtml =
            s.summary && s.status === 'in_progress'
              ? `<div class="pt-dim pt-one-line" style="padding-left:14px;font-size:11.5px" title="${esc(s.summary.trim())}">${esc(s.summary.trim())}</div>`
              : ''
          const notesHtml = (s.notes || [])
            .slice(-2)
            .map(n => `<div class="pt-dim pt-one-line" style="padding-left:14px;font-size:11.5px" title="${esc(String(n).trim())}">${esc(String(n).trim())}</div>`)
            .join('')
          return `<div class="pt-step pt-one-line ${cls}" title="${esc(s.text)}">${esc(s.text)}</div>${sumHtml}${notesHtml}`
        })
        .join('')}
      ${
        d.problemBlock
          ? `
        <div class="pt-bad">${esc(d.problemBlock.heading)}</div>
        <div class="pt-bad pt-one-line" title="${esc(d.problemBlock.titleLine)}">${esc(d.problemBlock.titleLine)}</div>
        ${d.problemBlock.detailLine ? `<div class="pt-dim pt-one-line" title="${esc(d.problemBlock.detailLine)}">${esc(d.problemBlock.detailLine)}</div>` : ''}
      `
          : ''
      }
      ${
        d.hiccupBlock
          ? `
        <div class="pt-dim" style="font-weight:600">${esc(d.hiccupBlock.heading)}</div>
        ${d.hiccupBlock.lines.map(l => `<div class="pt-dim pt-one-line" title="${esc(l)}">${esc(l)}</div>`).join('')}
      `
          : ''
      }
      ${
        d.outputsInline
          ? `
        <div class="pt-dim" style="font-weight:600">${esc(d.outputsInline.heading)}</div>
        ${d.outputsInline.items
          .slice(0, 5)
          .map(
            o => `
          <div class="pt-output-row">
            <span class="pt-good">${esc(o.label)}</span>
            <span class="pt-dim pt-one-line" style="flex:1" title="${esc(o.desc)}">${esc(o.desc)}</span>
            <button class="pt-btn" data-act="openFile" data-path="${esc(o.path)}">${esc(openLbl)}</button>
            <button class="pt-btn" data-act="openFolder" data-path="${esc(o.path)}">${esc(folderLbl)}</button>
          </div>
        `,
          )
          .join('')}
      `
          : ''
      }
      <div class="pt-dim" style="font-weight:600">${esc(d.actionsHeading)}</div>
      ${(d.actions || [])
        .slice(-6)
        .map(a => `<div class="pt-one-line ${a.state === 'error' ? 'pt-bad' : 'pt-dim'}" title="${esc(a.text)}">${esc(a.text)}</div>`)
        .join('')}
      <div style="display:flex;justify-content:flex-end;margin-top:2px">
        <button type="button" class="pt-link-btn" data-act="${collapseAct}">${esc(collapseLbl)}</button>
      </div>
    </div>
  `
}

const zoneCache = new Map()
let mountedMode = ''
let pointerDownAt = 0
let deferredVm = null
let pendingFocusTimer = null
let pressedBtn = null
let pressedX = 0
let pressedY = 0
let lastActivatedBtn = null
let lastActivatedAt = 0

function setZoneHtml(id, html) {
  const next = html || ''
  if (zoneCache.get(id) === next) return
  const el = document.getElementById(id)
  if (!el) return
  zoneCache.set(id, next)
  el.innerHTML = next
}

function ensureCardSkeleton(root, mode) {
  const modeLayout = mode === 'idle' ? 'idle' : 'hero'
  if (mountedMode === modeLayout && document.getElementById('pt-card-shell')) return
  mountedMode = modeLayout
  zoneCache.clear()
  if (modeLayout === 'idle') {
    root.innerHTML = `
      <div id="pt-card-shell" class="pt-card">
        <div id="pt-zone-idle" class="pt-row"></div>
        <div id="pt-zone-peer"></div>
        <div id="pt-zone-files"></div>
      </div>
    `
    return
  }
  root.innerHTML = `
    <div id="pt-card-shell" class="pt-card">
      <div class="pt-head-row">
        <div class="pt-head-left">
          <div id="pt-hero-ultra-slot"></div>
          <div id="pt-hero-title-slot" style="min-width:0;flex:1"></div>
        </div>
        <div id="pt-hero-actions" class="pt-actions"></div>
      </div>
      <div class="pt-hero-row">
        <div id="pt-hero-mascot-slot"></div>
        <div class="pt-hero-main">
          <div class="pt-bar-wrap">
            <div id="pt-hero-bar-slot"></div>
            <span id="pt-hero-pct-slot"></span>
            <span id="pt-hero-time-slot" class="pt-time-meta"></span>
          </div>
        </div>
      </div>
      <div id="pt-zone-meta"></div>
      <div id="pt-zone-steps"></div>
      <div id="pt-zone-skills"></div>
      <div id="pt-zone-tabs"></div>
      <div id="pt-zone-peer"></div>
      <div id="pt-zone-body"></div>
      <div id="pt-zone-outputs"></div>
      <div id="pt-zone-helpers"></div>
      <div id="pt-zone-renders"></div>
      <div id="pt-zone-details"></div>
      <div id="pt-zone-files"></div>
      <div id="pt-zone-radar"></div>
    </div>
  `
}

function render(vm, opts = {}) {
  const root = document.getElementById('card-root')
  if (!root || !vm) return

  // Never mutate DOM while user has mouse/pointer pressed down unless triggered by explicit user click action
  if (!opts.immediate && pointerDownAt > 0 && Date.now() - pointerDownAt < 1200) {
    deferredVm = vm
    return
  }
  deferredVm = null

  ensureCardSkeleton(root, vm.mode)

  if (vm.mode === 'idle') {
    const idleHtml = `
      ${!vm.isCompact ? `<div class="pt-mascot" role="img" aria-label="${esc(vm.mascotAlt)}">${vm.mascotSvg}</div>` : ''}
      <span class="pt-dim pt-one-line" style="flex:1" title="${esc(vm.text)}">${esc(vm.isCompact ? `${vm.mascotGlyph}  ${vm.text}` : vm.text)}</span>
      ${vm.hasLast ? `<button type="button" class="pt-btn" data-act="showReview">${esc(vm.showSummaryLabel)}</button>` : ''}
    `
    setZoneHtml('pt-zone-idle', idleHtml)
    setZoneHtml('pt-zone-peer', renderPeerBars(vm))
    setZoneHtml('pt-zone-files', renderKeyFiles(vm))
    return
  }

  // Shared hero mascot (only replaced if SVG/alt actually changed so animations never stutter)
  setZoneHtml(
    'pt-hero-mascot-slot',
    !vm.isCompact ? `<div class="pt-mascot" role="img" aria-label="${esc(vm.mascotAlt)}">${vm.mascotSvg}</div>` : '',
  )

  const pctSlot = document.getElementById('pt-hero-pct-slot')
  const timeSlot = document.getElementById('pt-hero-time-slot')

  if (vm.mode === 'live') {
    setZoneHtml('pt-hero-ultra-slot', vm.ultraBadge ? `<div class="pt-ultra">${esc(vm.ultraBadge)}</div>` : '')
    const liveTitle = vm.isCompact ? `${vm.mascotGlyph}  ${vm.title}` : vm.title
    setZoneHtml(
      'pt-hero-title-slot',
      `<div class="pt-title" title="${esc(liveTitle)}">${esc(liveTitle)}</div>`,
    )
    setZoneHtml(
      'pt-hero-bar-slot',
      !vm.isCompact ? `<div class="pt-bar" role="img" aria-label="${esc(vm.barAlt)}">${vm.barSvg}</div>` : '',
    )
    if (pctSlot) {
      pctSlot.className = 'pt-pct'
      pctSlot.style.color = vm.pctColor || ''
      if (pctSlot.textContent !== (vm.pctText || '')) pctSlot.textContent = vm.pctText || ''
    }
    if (timeSlot) {
      const tVal = vm.timeMeta || ''
      if (timeSlot.textContent !== tVal) timeSlot.textContent = tVal
    }
    setZoneHtml(
      'pt-hero-actions',
      `<button type="button" class="pt-btn pt-btn-details" data-act="toggleExpand">${esc(vm.labels?.details || 'Details')}</button>`,
    )
    setZoneHtml('pt-zone-meta', renderTelemetryBar(vm))
    setZoneHtml('pt-zone-steps', renderSegmentedSteps(vm))
    setZoneHtml('pt-zone-skills', renderSkills(vm))
    setZoneHtml('pt-zone-tabs', renderTabsBar(vm))
    setZoneHtml('pt-zone-peer', activeTab === 'overview' ? renderPeerBars(vm) : '')

    const b =
      vm.liveBubble ||
      (vm.said
        ? { kind: 'said', text: vm.said, raw: vm.saidRaw || vm.said }
        : vm.thinking
          ? { kind: 'thought', text: vm.thinking, raw: vm.thinking }
          : null)
    // Keep body structure stable across 1s elapsed clock ticks by updating #pt-live-status-line textContent separately
    const bodyStructureHtml =
      activeTab === 'overview'
        ? [
            vm.bgLine ? `<div class="pt-one-line" style="color:${esc(vm.pctColor)};font-size:12px" title="${esc(vm.bgLine)}">${esc(vm.bgLine)}</div>` : '',
            vm.status ? `<div id="pt-live-status-line" class="pt-one-line ${vm.isBig ? 'pt-bad' : 'pt-dim'}" title="${esc(vm.status)}"></div>` : '',
            vm.badDetail ? `<div class="pt-bad pt-one-line" title="${esc(vm.badDetail)}">${esc(vm.badDetail)}</div>` : '',
            vm.hiccupNote ? `<div class="pt-dim pt-one-line">${esc(vm.hiccupNote)}</div>` : '',
            ...(vm.wfLines || []).map(w => `<div class="pt-dim pt-one-line" title="${esc(w)}">${esc(w)}</div>`),
            b
              ? b.kind === 'said'
                ? `<div class="pt-row-nowrap"><div class="pt-said pt-one-line" style="flex:1" title="${esc(b.text)}">${esc(b.text)}</div><button type="button" class="pt-btn" data-copy="${esc(b.raw || b.text)}">${esc(vm.labels?.copy || 'Copy')}</button></div>`
                : `<div class="pt-thought pt-one-line" title="${esc(b.text)}">${esc(b.text)}</div>`
              : '',
          ]
            .filter(Boolean)
            .join('')
        : ''

    setZoneHtml(
      'pt-zone-body',
      activeTab === 'activity'
        ? renderActivityTab(vm)
        : bodyStructureHtml
          ? `<div class="pt-body-stack${vm.isCompact ? ' pt-body-compact' : ''}">${bodyStructureHtml}</div>`
          : '',
    )
    if (activeTab === 'overview' && vm.status) {
      const stEl = document.getElementById('pt-live-status-line')
      if (stEl && stEl.textContent !== vm.status) stEl.textContent = vm.status
    }
    setZoneHtml('pt-zone-outputs', activeTab === 'files' && vm.allOutputs ? renderOutputs({ ...vm, outputsView: vm.allOutputs }) : '')
    setZoneHtml(
      'pt-zone-helpers',
      activeTab === 'team' ? renderHelpers(vm, { showFilter: true }) : activeTab === 'overview' ? renderHelpers(vm, { previewLimit: 3 }) : '',
    )
    setZoneHtml('pt-zone-renders', activeTab === 'overview' ? renderRenders(vm) : '')
    setZoneHtml('pt-zone-details', activeTab === 'overview' ? renderDetails(vm) : '')
    setZoneHtml('pt-zone-files', activeTab === 'files' || activeTab === 'overview' ? renderKeyFiles(vm) : '')
    setZoneHtml('pt-zone-radar', renderOtherChatsRadar(vm))
    return
  }

  if (vm.mode === 'background') {
    setZoneHtml('pt-hero-ultra-slot', vm.ultraBadge ? `<div class="pt-ultra">${esc(vm.ultraBadge)}</div>` : '')
    const bgTitle = vm.isCompact ? `${vm.mascotGlyph}  ${vm.head}` : vm.head
    setZoneHtml(
      'pt-hero-title-slot',
      `<div class="pt-title" style="color:${esc(vm.tone)}" title="${esc(bgTitle)}">${esc(bgTitle)}</div>`,
    )
    setZoneHtml(
      'pt-hero-bar-slot',
      !vm.isCompact ? `<div class="pt-bar" role="img" aria-label="${esc(vm.barAlt)}">${vm.barSvg}</div>` : '',
    )
    if (pctSlot) {
      pctSlot.className = 'pt-pct'
      pctSlot.style.color = vm.tone || ''
      if (pctSlot.textContent !== (vm.leftText || '')) pctSlot.textContent = vm.leftText || ''
    }
    if (timeSlot && timeSlot.textContent !== '') timeSlot.textContent = ''
    setZoneHtml(
      'pt-hero-actions',
      `<button type="button" class="pt-btn" data-copy="${esc(vm.copyPayload)}">${esc(vm.labels?.copy || 'Copy')}</button>` +
        `<button type="button" class="pt-btn pt-btn-details" data-act="toggleExpand">${esc(vm.labels?.details || 'Details')}</button>`,
    )
    setZoneHtml('pt-zone-meta', renderTelemetryBar(vm))
    setZoneHtml('pt-zone-steps', renderSegmentedSteps(vm))
    setZoneHtml('pt-zone-skills', renderSkills(vm))
    setZoneHtml('pt-zone-tabs', renderTabsBar(vm))
    setZoneHtml('pt-zone-peer', activeTab === 'overview' ? renderPeerBars(vm) : '')

    const bgBodyHtml =
      activeTab === 'overview'
        ? [
            ...(vm.lines || []).map(l => `<div class="pt-dim pt-one-line" title="${esc(l)}">${esc(l)}</div>`),
            vm.backNote ? `<div class="pt-dim pt-one-line">${esc(vm.backNote)}</div>` : '',
            vm.lastSummary ? `<div class="pt-dim pt-one-line" title="${esc(vm.lastSummary)}">${esc(vm.lastSummary)}</div>` : '',
          ]
            .filter(Boolean)
            .join('')
        : ''

    setZoneHtml(
      'pt-zone-body',
      activeTab === 'activity'
        ? renderActivityTab(vm)
        : bgBodyHtml
          ? `<div class="pt-body-stack${vm.isCompact ? ' pt-body-compact' : ''}">${bgBodyHtml}</div>`
          : '',
    )
    setZoneHtml('pt-zone-outputs', activeTab === 'files' && vm.allOutputs ? renderOutputs({ ...vm, outputsView: vm.allOutputs }) : '')
    setZoneHtml(
      'pt-zone-helpers',
      activeTab === 'team' ? renderHelpers(vm, { showFilter: true }) : activeTab === 'overview' ? renderHelpers(vm, { previewLimit: 4 }) : '',
    )
    setZoneHtml('pt-zone-renders', '')
    setZoneHtml('pt-zone-details', activeTab === 'overview' ? renderDetails(vm) : '')
    setZoneHtml('pt-zone-files', activeTab === 'files' || activeTab === 'overview' ? renderKeyFiles(vm) : '')
    setZoneHtml('pt-zone-radar', renderOtherChatsRadar(vm))
    return
  }

  // Review mode
  setZoneHtml('pt-hero-ultra-slot', '')
  const revTitle = vm.isCompact ? `${vm.mascotGlyph}  ${vm.line}` : vm.line
  setZoneHtml(
    'pt-hero-title-slot',
    `<div class="pt-one-line ${vm.isProblem ? 'pt-bad' : vm.justDone ? 'pt-good' : 'pt-title'}" title="${esc(revTitle)}">${esc(revTitle)}</div>`,
  )
  setZoneHtml(
    'pt-hero-bar-slot',
    !vm.isCompact ? `<div class="pt-bar pt-bar-review" role="img" aria-label="${esc(vm.barAlt)}">${vm.barSvg}</div>` : '',
  )
  if (pctSlot) {
    pctSlot.className = vm.justDone ? 'pt-good' : 'pt-dim'
    pctSlot.style.color = ''
    if (pctSlot.textContent !== (vm.pctLabel || '')) pctSlot.textContent = vm.pctLabel || ''
  }
  if (timeSlot && timeSlot.textContent !== '') timeSlot.textContent = ''
  setZoneHtml(
    'pt-hero-actions',
    `<button type="button" class="pt-btn" data-copy="${esc(vm.copySummaryPayload)}">${esc(vm.labels?.copy || 'Copy')}</button>` +
      `<button type="button" class="pt-btn pt-btn-details" data-act="toggleReview">${esc(vm.labels?.review || 'Review')}</button>` +
      `<button type="button" class="pt-btn" data-act="hideReview">${esc(vm.labels?.hide || '✕')}</button>`,
  )
  setZoneHtml('pt-zone-meta', renderTelemetryBar(vm))
  setZoneHtml('pt-zone-steps', renderSegmentedSteps(vm))
  setZoneHtml('pt-zone-skills', renderSkills(vm))
  setZoneHtml('pt-zone-tabs', renderTabsBar(vm))
  setZoneHtml('pt-zone-peer', activeTab === 'overview' ? renderPeerBars(vm) : '')

  const revBodyHtml =
    activeTab === 'overview'
      ? [
          vm.summary ? `<div class="pt-dim pt-one-line" title="${esc(vm.summary)}">${esc(vm.summary)}</div>` : '',
          vm.badDetail ? `<div class="pt-bad pt-one-line" title="${esc(vm.badDetail)}">${esc(vm.badDetail)}</div>` : '',
          vm.outputsCount > 0
            ? `<div class="pt-row-nowrap"><button type="button" class="pt-btn" data-act="toggleOutputs">${esc(vm.outputsButtonLabel)}</button><span class="pt-dim pt-one-line">${esc(vm.outputsSummaryLine)}</span></div>`
            : '',
        ]
          .filter(Boolean)
          .join('')
      : ''

  setZoneHtml(
    'pt-zone-body',
    activeTab === 'activity'
      ? renderActivityTab(vm)
      : revBodyHtml
        ? `<div class="pt-body-stack pt-body-review${vm.isCompact ? ' pt-body-compact' : ''}">${revBodyHtml}</div>`
        : '',
  )
  setZoneHtml(
    'pt-zone-outputs',
    activeTab === 'files' && vm.allOutputs ? renderOutputs({ ...vm, outputsView: vm.allOutputs }) : activeTab === 'overview' ? renderOutputs(vm) : '',
  )
  setZoneHtml('pt-zone-details', activeTab === 'overview' ? renderDetails(vm) : '')
  setZoneHtml(
    'pt-zone-helpers',
    activeTab === 'team' ? renderHelpers(vm, { showFilter: true }) : activeTab === 'overview' ? renderHelpers(vm, { previewLimit: 3 }) : '',
  )
  setZoneHtml('pt-zone-renders', '')
  setZoneHtml('pt-zone-files', activeTab === 'files' || activeTab === 'overview' ? renderKeyFiles(vm) : '')
  setZoneHtml('pt-zone-radar', renderOtherChatsRadar(vm))
}

function activateButton(btn) {
  if (!btn) return
  const now = Date.now()
  if (lastActivatedBtn === btn && now - lastActivatedAt < 320) return
  lastActivatedBtn = btn
  lastActivatedAt = now
  if (btn.dataset.tab) {
    activeTab = btn.dataset.tab
    if (currentVm) render(currentVm, { immediate: true })
    return
  }
  if (btn.dataset.teamfilter) {
    teamFilter = btn.dataset.teamfilter
    if (currentVm) render(currentVm, { immediate: true })
    return
  }
  if (btn.dataset.actfilter) {
    activityFilter = btn.dataset.actfilter
    if (currentVm) render(currentVm, { immediate: true })
    return
  }
  if (btn.dataset.copy !== undefined) {
    copyText(btn.dataset.copy, '✔ Copied path', btn)
    return
  }
  if (btn.dataset.act) {
    sendAction(btn.dataset.act, {
      path: btn.dataset.path,
      agentId: btn.dataset.agent,
    })
  }
}

document.addEventListener(
  'pointerdown',
  ev => {
    if (ev.button !== undefined && ev.button !== 0) return
    pointerDownAt = Date.now()
    pressedBtn = ev.target && ev.target.closest ? ev.target.closest('button') : null
    pressedX = ev.clientX || 0
    pressedY = ev.clientY || 0
  },
  true,
)

function releasePointer(ev, allowFallback) {
  const btn = pressedBtn
  const dx = Math.abs((ev?.clientX || 0) - pressedX)
  const dy = Math.abs((ev?.clientY || 0) - pressedY)
  pressedBtn = null
  setTimeout(() => {
    pointerDownAt = 0
    if (deferredVm) {
      const pending = deferredVm
      deferredVm = null
      render(pending)
    }
  }, 90)
  // If Electron/webview focus activation consumed the native click event, fire cleanly after 45ms
  if (allowFallback && btn && dx < 14 && dy < 14 && (ev?.button === undefined || ev.button === 0)) {
    const upTarget = ev?.target && ev.target.closest ? ev.target.closest('button') : null
    if (!upTarget || upTarget === btn) {
      setTimeout(() => {
        if (lastActivatedBtn === btn && Date.now() - lastActivatedAt < 320) return
        activateButton(btn)
      }, 45)
    }
  }
}

document.addEventListener('pointerup', ev => releasePointer(ev, true), true)
document.addEventListener('pointercancel', ev => releasePointer(ev, false), true)

document.addEventListener('click', ev => {
  const btn = ev.target && ev.target.closest ? ev.target.closest('button') : null
  if (!btn) return
  activateButton(btn)
})

async function pollState(opts = {}) {
  try {
    const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : window.fetch.bind(window)
    const nowHostCid = getHostConvId()
    if (nowHostCid && nowHostCid !== lastHostConvId) {
      lastHostCidChanged(nowHostCid)
      opts = { ...opts, mount: true }
    }
    const params = new URLSearchParams()
    if (nowHostCid) {
      params.set('cid', nowHostCid)
      params.set('host', '1')
    } else {
      params.set('auto', '1')
    }
    if (!document.hidden) params.set('visible', '1')
    if (opts.mount) params.set('mount', '1')
    if (opts.focus) params.set('focus', '1')

    const res = await fetcher(`/api/state?${params.toString()}`, { cache: 'no-store' })
    if (!res.ok) return
    const data = await res.json()
    if (data.uiVersion) {
      if (activeUiVersion && data.uiVersion !== activeUiVersion) {
        window.location.reload()
        return
      }
      activeUiVersion = data.uiVersion
    }
    if (data.conversationId) resolvedConvId = data.conversationId
    otherActiveChats = Array.isArray(data.otherActiveChats) ? data.otherActiveChats : []
    if (data.viewModel) {
      currentVm = applyOptimisticDismissals(upgradeLegacyVm(data.viewModel))
      render(currentVm)
    }
  } catch {
    // ignore transient poll failure
  }
}

function lastHostCidChanged(nextCid) {
  lastHostConvId = nextCid
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    pollState({ mount: true })
  }
})

// Never trigger an immediate DOM poll right on window focus (mousedown inside an unfocused webview
// fires focus BEFORE mouseup, which previously raced and wiped buttons mid-click!).
window.addEventListener('focus', () => {
  if (!document.hidden) {
    const cid = getHostConvId() || resolvedConvId
    if (cid) notifyHostFocus(cid, false)
    if (pendingFocusTimer) clearTimeout(pendingFocusTimer)
    pendingFocusTimer = setTimeout(() => {
      pendingFocusTimer = null
      if (!document.hidden && pointerDownAt === 0) {
        pollState({ focus: true })
      }
    }, 350)
  }
})

pollState({ mount: !document.hidden })
setInterval(() => {
  if (pointerDownAt > 0 && Date.now() - pointerDownAt < 1200) return
  pollState()
}, 1400)
