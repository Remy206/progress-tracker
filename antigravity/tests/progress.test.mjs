import { describe, test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { mascotSvg, mascotAlt, mascotGlyph, claudeMascotSvg, claudeMascotAlt, barSvg } from '../core/mascot.mjs'
import { detectLang, setLang, T } from '../core/i18n.mjs'
import {
  createInitialState,
  handleTurnStart,
  handlePreToolUse,
  handlePostToolUse,
  handleTurnComplete,
  handleProgressTool,
  applyPlanCall,
  pollLiveState,
  buildViewModel,
  parseTaskMd,
  syncFromAntigravity,
  lastModelStepWasSilentToolBatch,
  recordUiFocus,
  readUiFocus,
  ensureServerSession,
  isUserConversation,
  resolveActiveConversationId,
  plainLine,
  dedupeKeyFiles,
  matchPendingMcpConversationId,
  unpinFileInState,
  formatTailPath,
  fileBadgeInfo,
  targetOf,
  publishAntigravityIdeLive,
} from '../core/tracker.mjs'
import { renderCardHtml } from '../core/card_html.mjs'

// Helper to flatten viewModel into searchable plain text + image descriptors (matching original test helper)
function collectView(vm) {
  const texts = []
  const imgs = []

  const pushText = t => {
    if (t !== undefined && t !== null && String(t) !== '') texts.push(String(t))
  }
  const pushImg = (src, alt) => {
    if (src) imgs.push({ src, alt: alt || '' })
  }

  if (!vm) return { text: '', imgs }

  if (!vm.isCompact && vm.mascotSvg) pushImg(vm.mascotSvg, vm.mascotAlt)
  if (!vm.isCompact && vm.barSvg) pushImg(vm.barSvg, vm.barAlt)

  pushText(vm.ultraBadge)
  pushText(vm.isCompact && vm.mascotGlyph ? `${vm.mascotGlyph}  ${vm.title || vm.head || vm.line || vm.text || ''}` : vm.title || vm.head || vm.line || vm.text)
  pushText(vm.pctText)
  pushText(vm.timeMeta)
  pushText(vm.leftText)
  pushText(vm.pctLabel)
  if (Array.isArray(vm.stepStrip)) {
    for (const s of vm.stepStrip) pushText(s.label)
  }
  if (vm.claudeBar) {
    if (!vm.isCompact && vm.claudeBar.barSvg) pushImg(vm.claudeBar.barSvg, vm.claudeBar.pctText)
    pushText(vm.claudeBar.title)
    pushText(vm.claudeBar.badge)
    pushText(vm.claudeBar.pctText)
    pushText(vm.claudeBar.timeMeta)
    pushText(vm.claudeBar.status)
  }
  pushText(vm.bgLine)
  pushText(vm.status)
  pushText(vm.summary)
  pushText(vm.badDetail)
  pushText(vm.hiccupNote)
  pushText(vm.said)
  pushText(vm.backNote)
  pushText(vm.lastSummary)
  pushText(vm.outputsButtonLabel)
  pushText(vm.outputsSummaryLine)
  pushText(vm.showSummaryLabel)
  if (vm.labels) {
    pushText(vm.labels.details)
    pushText(vm.labels.review)
    pushText(vm.labels.copy)
  }

  for (const w of vm.wfLines || []) pushText(w)
  for (const l of vm.lines || []) pushText(l)

  if (vm.helpers) {
    pushText(vm.labels?.helpers)
    pushText(vm.helpers.headerCount)
    for (const it of vm.helpers.items || []) {
      if (!vm.isCompact) {
        pushImg(it.mascotSvg, it.mascotAlt)
        pushImg(it.miniBarSvg, `${it.pct}%`)
      }
      pushText(it.buttonText)
    }
    if (vm.helpers.selected) {
      pushText(vm.helpers.selected.summary)
      for (const e of vm.helpers.selected.entries || []) pushText(e.text)
    }
  }

  if (vm.renders) {
    pushText(vm.labels?.renders)
    pushText(vm.renders.runningCount)
    if (vm.renders.collapsed && vm.renders.summaryText) {
      pushText(vm.renders.summaryText)
    } else {
      for (const r of vm.renders.items || []) {
        if (!vm.isCompact) pushImg(r.miniBarSvg, `${r.pct}%`)
        pushText(r.text)
      }
    }
  }

  if (vm.outputsView) {
    pushText(vm.outputsView.heading)
    for (const o of vm.outputsView.items || []) {
      pushText(`${o.icon} ${o.name}${o.editedTag} ${o.meta}`)
    }
  }

  if (vm.details) {
    pushText(vm.details.stepsHeading)
    for (const s of vm.details.steps || []) pushText(s.text)
    if (vm.details.problemBlock) {
      pushText(vm.details.problemBlock.heading)
      pushText(vm.details.problemBlock.titleLine)
      pushText(vm.details.problemBlock.detailLine)
    }
    if (vm.details.hiccupBlock) {
      pushText(vm.details.hiccupBlock.heading)
      for (const l of vm.details.hiccupBlock.lines || []) pushText(l)
    }
    if (vm.details.outputsInline) {
      pushText(vm.details.outputsInline.heading)
      for (const o of vm.details.outputsInline.items || []) {
        pushText(`${o.label} ${o.desc}`)
      }
    }
    pushText(vm.details.actionsHeading)
    for (const a of vm.details.actions || []) pushText(a.text)
  }

  for (const kf of vm.keyFiles || []) {
    pushText(kf.label)
    pushText(kf.shortPath)
  }

  return { text: texts.join('\n'), imgs }
}

describe('Progress Tracker (Antigravity Port of v0.26.0)', () => {
  let state

  beforeEach(() => {
    delete process.env.CLAUDE_PROGRESS_COMPACT
    delete process.env.AGY_PROGRESS_COMPACT
    setLang('en')
    state = createInitialState()
  })

  afterEach(() => {
    delete process.env.CLAUDE_PROGRESS_COMPACT
    delete process.env.AGY_PROGRESS_COMPACT
  })

  test('1. renders sleeping mascot and Idle when nothing has happened', () => {
    const vm = buildViewModel(state)
    const { text, imgs } = collectView(vm)
    assert.match(text, /Idle · ready/)
    assert.ok(imgs.some(i => /asleep/.test(i.alt)))
  })

  test('2. tracks plan steps and shows progress bar + percentage while working', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Build the video export pipeline', turnId: 't1' }, now)
    handleProgressTool(
      state,
      {
        title: 'Build the video export pipeline',
        steps: ['Read settings', 'Render scenes', 'Mux audio', 'Verify output'],
        done: 2,
        doing: 3,
      },
      now,
    )

    const vm = buildViewModel(state, now)
    const { text, imgs } = collectView(vm)
    assert.match(text, /Build the video export pipeline/)
    assert.match(text, /step 3 of 4/)
    assert.match(text, /50%/)
    assert.match(text, /Mux audio/)
    assert.ok(imgs.some(i => /working/.test(i.alt)))
    assert.ok(imgs.some(i => i.alt === '50% done'))
  })

  test('3. translates tool names into plain friendly words in the Details log', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Fix bug', turnId: 't2' }, now)
    const p1 = handlePreToolUse(state, { tool: 'Read', input: { file_path: 'C:\\proj\\app.ts' } }, now)
    handlePostToolUse(state, p1, { isError: false }, now)
    const p2 = handlePreToolUse(state, { tool: 'Edit', input: { file_path: 'C:\\proj\\app.ts' } }, now)
    handlePostToolUse(state, p2, { isError: false }, now)

    state.expanded = true
    const { text } = collectView(buildViewModel(state, now))
    assert.match(text, /Reading file: app\.ts/)
    assert.match(text, /Editing file: app\.ts/)
  })

  test('4. treats 1-2 tool errors that Claude recovers from as a minor hiccup, not a problem', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Run tests', turnId: 't3' }, now)
    const p1 = handlePreToolUse(state, { tool: 'Bash', input: { command: 'npm test', description: 'run test suite' } }, now)
    handlePostToolUse(state, p1, { isError: true, errorMessage: 'Command exited with code 1: 1 test failed' }, now)
    const p2 = handlePreToolUse(state, { tool: 'Edit', input: { file_path: 'C:\\proj\\fix.ts' } }, now)
    handlePostToolUse(state, p2, { isError: false }, now)

    const { text, imgs } = collectView(buildViewModel(state, now))
    assert.match(text, /1 hiccup, Claude is handling it/)
    assert.ok(imgs.some(i => /working/.test(i.alt)))

    handleTurnComplete(state, { turnId: 't3', reason: 'answer', answer: 'Fixed the failing test and re-ran the suite.', durationMs: 8000 }, now + 8000)
    const after = collectView(buildViewModel(state, now + 8000))
    assert.match(after.text, /🎉/)
    assert.match(after.text, /1 hiccup handled/)
    assert.doesNotMatch(after.text, /stopped on a problem/)
  })

  test('5. escalates to a real problem after 3 failures in a row', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Deploy', turnId: 't3b' }, now)
    for (let i = 0; i < 3; i++) {
      const p = handlePreToolUse(state, { tool: 'Bash', input: { command: 'deploy.sh' } }, now)
      handlePostToolUse(state, p, { isError: true, errorMessage: 'Permission denied (publickey)' }, now)
    }

    const { text, imgs } = collectView(buildViewModel(state, now))
    assert.match(text, /✖ running a command failed \(3 times in a row\)/)
    assert.match(text, /Permission denied \(publickey\)/)
    assert.ok(imgs.some(i => /tired and sweaty/.test(i.alt)))
  })

  test('6. shows victory mascot right after completion, then resets to 0% ready and lets you review', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Clean up files', turnId: 't4' }, now)
    handleProgressTool(state, { title: 'Clean up files', steps: ['Find old files', 'Remove duplicates'], done: 2 }, now)
    handleTurnComplete(state, { turnId: 't4', reason: 'answer', answer: 'Removed 12 duplicate files and freed 400 MB.', durationMs: 14000 }, now)

    const live = collectView(buildViewModel(state, now + 1000))
    assert.match(live.text, /🎉 Clean up files · finished 2\/2 steps in 14s/)
    assert.match(live.text, /100%/)
    assert.match(live.text, /Removed 12 duplicate files and freed 400 MB\./)
    assert.ok(live.imgs.some(i => /jumps for joy/.test(i.alt)))

    // Simulate 61 seconds passing so victory animation ends
    const cooled = collectView(buildViewModel(state, now + 61_000))
    assert.match(cooled.text, /0% · ready for the next task/)
    assert.ok(cooled.imgs.some(i => /asleep/.test(i.alt)))

    state.reviewOpen = true
    const rev = collectView(buildViewModel(state, now + 61_000))
    assert.match(rev.text, /Steps \(2\/2 done\)/)
    assert.match(rev.text, /✔ 1\. Find old files/)
    assert.match(rev.text, /✔ 2\. Remove duplicates/)

    state.reviewHidden = true
    state.reviewOpen = false
    const hidden = collectView(buildViewModel(state, now + 61_000))
    assert.match(hidden.text, /Idle · all good/)
    assert.match(hidden.text, /Show summary/)
  })

  test('7. collects files created or edited into the Outputs tab with Open and Folder buttons', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-out-'))
    const vid = join(tmp, 'final_cut.mp4')
    const doc = join(tmp, 'SUMMARY.md')
    writeFileSync(vid, 'fake-mp4')
    writeFileSync(doc, '# Summary')

    const now = Date.now()
    handleTurnStart(state, { text: 'Export video and summary', turnId: 't-out' }, now)
    const p1 = handlePreToolUse(state, { tool: 'Write', input: { file_path: doc } }, now)
    handlePostToolUse(state, p1, { isError: false }, now)
    const p2 = handlePreToolUse(state, { tool: 'Bash', input: { command: `ffmpeg -i in.mp4 "${vid}"`, description: 'render final video' } }, now)
    handlePostToolUse(state, p2, { isError: false }, now)
    handleTurnComplete(state, { turnId: 't-out', reason: 'answer', answer: 'Video and summary are ready.', durationMs: 5000 }, now)

    const doneVm = buildViewModel(state, now)
    const doneView = collectView(doneVm)
    assert.match(doneView.text, /📦 Outputs \(2\)/)
    assert.match(doneView.text, /1 video · 1 document/)

    state.outputsOpen = true
    const openVm = buildViewModel(state, now)
    const openView = collectView(openVm)
    assert.match(openView.text, /Made in this task/)
    assert.match(openView.text, /final_cut\.mp4/)
    assert.match(openView.text, /SUMMARY\.md/)
    assert.equal(openVm.labels.open, 'Open')
    assert.equal(openVm.labels.folder, 'Folder')
    assert.equal(openVm.labels.copyPath, 'Copy path')

    rmSync(tmp, { recursive: true, force: true })
  })

  test('8. pins key files at the bottom from user prompt and progress({pin}), and unpins them', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-pin-'))
    const brief = join(tmp, 'PROJECT_BRIEF.md')
    const outDir = join(tmp, 'exports')
    writeFileSync(brief, '# Brief')

    const now = Date.now()
    handleTurnStart(state, { text: `Follow ${brief} and build it`, turnId: 't-pin' }, now)
    handleProgressTool(
      state,
      {
        title: 'Build from brief',
        steps: ['Read brief', 'Export'],
        doing: 1,
        pin: [{ path: outDir, label: 'Exports folder' }],
      },
      now,
    )

    const live = collectView(buildViewModel(state, now))
    assert.match(live.text, /⭐ PROJECT_BRIEF\.md/)
    assert.match(live.text, /📁 Exports folder/)

    handleProgressTool(state, { unpin: 'Exports folder' }, now)
    const afterUnpin = collectView(buildViewModel(state, now))
    assert.match(afterUnpin.text, /⭐ PROJECT_BRIEF\.md/)
    assert.doesNotMatch(afterUnpin.text, /Exports folder/)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('9. skips markdown tables and headings when picking the 1-sentence summary', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Compare codecs', turnId: 't-md' }, now)
    handleTurnComplete(
      state,
      {
        turnId: 't-md',
        reason: 'answer',
        answer: '# Results\n| Codec | Size |\n|---|---|\n| H.264 | 18 MB |\n\nH.264 gave the smallest file with clean quality.',
        durationMs: 3000,
      },
      now,
    )

    const { text } = collectView(buildViewModel(state, now))
    assert.match(text, /H\.264 gave the smallest file with clean quality\./)
    assert.doesNotMatch(text, /\| Codec \|/)
  })

  test('10. switches to compact glyph mode when CLAUDE_PROGRESS_COMPACT=1', () => {
    process.env.CLAUDE_PROGRESS_COMPACT = '1'
    const now = Date.now()
    handleTurnStart(state, { text: 'Quick check', turnId: 't5' }, now)
    const { text, imgs } = collectView(buildViewModel(state, now))
    assert.equal(imgs.length, 0)
    assert.match(text, /Quick check/)
  })

  test('11. tracks sub-agents and lets you click a helper to inspect its actions', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Audit repo with helpers', turnId: 't6' }, now)
    const p1 = handlePreToolUse(state, { tool: 'Agent', agentId: 'helper-1', input: { description: 'Audio QC helper' } }, now)
    const p2 = handlePreToolUse(state, { tool: 'Bash', agentId: 'helper-1', input: { command: 'ffmpeg -i a.mp4', description: 'check loudness' } }, now)
    handlePostToolUse(state, p2, { isError: false }, now)

    const live = collectView(buildViewModel(state, now))
    assert.match(live.text, /Helpers/)
    assert.match(live.text, /1 working · 0 done/)
    assert.match(live.text, /Audio QC helper/)
    assert.match(live.text, /1 helper working/)

    state.focus = 'helper-1'
    const focused = collectView(buildViewModel(state, now))
    assert.match(focused.text, /running a command: check loudness/i)

    handlePostToolUse(state, p1, { isError: false }, now + 1000)
    const done = collectView(buildViewModel(state, now + 1000))
    assert.match(done.text, /0 working · 1 done/)
  })

  test('12. tracks parallel render jobs via progress({renders}) and auto-detects render commands', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Render 3 scenes', turnId: 't7' }, now)
    handleProgressTool(
      state,
      {
        title: 'Render 3 scenes',
        steps: ['Render scenes', 'Concat'],
        doing: 1,
        renders: [
          { id: 's1', label: 'Scene 1 intro', status: 'done', done: 180, total: 180 },
          { id: 's2', label: 'Scene 2 shrine', status: 'running', done: 90, total: 180 },
        ],
      },
      now,
    )
    const pRender = handlePreToolUse(state, { tool: 'Bash', input: { command: 'npx remotion render Scene3 out.mp4', description: 'Scene 3 map' } }, now)

    const live = collectView(buildViewModel(state, now))
    assert.match(live.text, /Renders/)
    assert.match(live.text, /2 running/)
    assert.match(live.text, /100% · Scene 1 intro/)
    assert.match(live.text, /50% · Scene 2 shrine · 0s · 90\/180/)
    assert.match(live.text, /Scene 3 map/)

    handlePostToolUse(state, pRender, { isError: false }, now + 1000)
    const after = collectView(buildViewModel(state, now + 1000))
    assert.match(after.text, /1 running/)
  })

  test('13. stays in Background work mode when a turn ends while a background job or wakeup is still active', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Render v9b in background and watch it', turnId: 't8' }, now)
    const p1 = handlePreToolUse(
      state,
      {
        tool: 'Bash',
        input: { command: 'node render_v9b.mjs', description: 'Render v9b full video', run_in_background: true },
      },
      now,
    )
    handlePostToolUse(state, p1, { isError: false, output: 'Command running in background with ID: bg1' }, now)
    const p2 = handlePreToolUse(state, { tool: 'ScheduleWakeup', input: { delaySeconds: 270, reason: 'check render progress' } }, now)
    handlePostToolUse(state, p2, { isError: false }, now)
    handleTurnComplete(
      state,
      {
        turnId: 't8',
        reason: 'answer',
        answer: 'Started the render and scheduled a check-in.',
        durationMs: 3000,
      },
      now,
    )

    const bg = collectView(buildViewModel(state, now))
    assert.match(bg.text, /⏳ Render v9b full video/)
    assert.match(bg.text, /first run of this kind, no % yet/)
    assert.match(bg.text, /● Render v9b full video/)
    assert.match(bg.text, /Claude checks back in 4m 30s · you can keep chatting/)
    assert.doesNotMatch(bg.text, /🎉/)
    assert.ok(bg.imgs.some(i => /working/.test(i.alt)))

    handleTurnStart(state, { text: '<task-notification><task-id>bg1</task-id><status>completed</status></task-notification>', turnId: 't9' }, now + 5000)
    handleTurnComplete(state, { turnId: 't9', reason: 'answer', answer: 'v9b render finished cleanly.', durationMs: 2000 }, now + 7000)

    const after = collectView(buildViewModel(state, now + 7000))
    assert.doesNotMatch(after.text, /In the background/)
    assert.match(after.text, /🎉/)
  })

  test('14. drives the main progress bar from a background job log file and clears when the log says finished', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-bg-'))
    const logPath = join(tmp, 'bg-render.output')
    writeFileSync(logPath, 'Starting render\nRendered 75/300 frames\n')

    const now = Date.now()
    handleTurnStart(state, { text: 'Render full short in background', turnId: 't-bg-log' }, now)
    const p1 = handlePreToolUse(
      state,
      {
        tool: 'Bash',
        input: { command: 'node render.mjs', description: 'Render full short', run_in_background: true },
      },
      now,
    )
    handlePostToolUse(state, p1, { isError: false, output: `Command running in background with ID: b77. Output is being written to: ${logPath}` }, now)
    handleTurnComplete(state, { turnId: 't-bg-log', reason: 'answer', answer: 'Rendering in background.', durationMs: 2000 }, now)

    const mid = collectView(buildViewModel(state, now + 1000))
    assert.match(mid.text, /⏳ Render full short/)
    assert.match(mid.text, /25%/)
    assert.match(mid.text, /75\/300/)
    assert.ok(mid.imgs.some(i => i.alt === '25% done'))

    writeFileSync(logPath, 'Starting render\nRendered 300/300 frames\n✓ Built Rem_Ep1.mp4 in 42s\n')
    pollLiveState(state, now + 42_000)
    const done = collectView(buildViewModel(state, now + 42_000))
    assert.doesNotMatch(done.text, /⏳/)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('15. shows target file growth for single-file renders and listening status for servers', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-grow-'))
    const mp4 = join(tmp, 'Rem_Ep1_v9.mp4')
    writeFileSync(mp4, Buffer.alloc(1024 * 1024 * 3)) // 3 MB

    const now = Date.now()
    handleTurnStart(state, { text: 'Render and start bridge', turnId: 't-grow' }, now)
    const p1 = handlePreToolUse(
      state,
      {
        tool: 'Bash',
        input: { command: `ffmpeg -i a.mp4 "${mp4}"`, description: 'Final mux Rem_Ep1_v9.mp4', run_in_background: true },
      },
      now,
    )
    handlePostToolUse(state, p1, { isError: false, output: 'Command running in background with ID: bg-mux' }, now)

    const p2 = handlePreToolUse(
      state,
      {
        tool: 'Bash',
        input: { command: 'python receiver.py --port 8765', description: 'receiver.py webhook listener', run_in_background: true },
      },
      now,
    )
    handlePostToolUse(state, p2, { isError: false, output: 'Command running in background with ID: bg-srv' }, now)
    handleTurnComplete(state, { turnId: 't-grow', reason: 'answer', answer: 'Running.', durationMs: 1000 }, now)

    pollLiveState(state, now + 1000)
    const view = collectView(buildViewModel(state, now + 1000))
    assert.match(view.text, /writing Rem_Ep1_v9\.mp4 · 3 MB, growing/)
    assert.match(view.text, /🟢 listening \(silence is normal\)/)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('16. learns job duration from a finished run and estimates % + time left on the next similar run', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-learn-'))
    const log1 = join(tmp, 'r1.output')
    writeFileSync(log1, 'Rendering...\n')

    const t0 = Date.now()
    handleTurnStart(state, { text: 'Render v9b', turnId: 't-l1' }, t0)
    const p1 = handlePreToolUse(
      state,
      {
        tool: 'Bash',
        input: { command: 'node render_v9b.mjs', description: 'Render v9b full video', run_in_background: true },
      },
      t0,
    )
    handlePostToolUse(state, p1, { isError: false, output: `Command running in background with ID: b1. Output is being written to: ${log1}` }, t0)
    // Backdate startedAt by 40s so elapsed >= 5s
    state.bgJobs[0].startedAt = t0 - 40_000
    writeFileSync(log1, 'Rendering...\nRender complete!\n')
    pollLiveState(state, t0)

    assert.equal(state.jobHistory.length, 1)

    // Second run of a similar job (v10 instead of v9b) with NO % in log
    handleTurnStart(state, { text: 'Render v10', turnId: 't-l2' }, t0 + 1000)
    const p2 = handlePreToolUse(
      state,
      {
        tool: 'Bash',
        input: { command: 'node render_v10.mjs', description: 'Render v10 full video', run_in_background: true },
      },
      t0 + 1000,
    )
    handlePostToolUse(state, p2, { isError: false, output: 'Command running in background with ID: b2' }, t0 + 1000)
    state.bgJobs[0].startedAt = t0 + 1000 - 20_000
    handleTurnComplete(state, { turnId: 't-l2', reason: 'answer', answer: 'Started v10.', durationMs: 1000 }, t0 + 1000)

    const view = collectView(buildViewModel(state, t0 + 1000))
    assert.match(view.text, /~50%/)
    assert.match(view.text, /based on 1 past run/)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('17. tracks background Agent helpers and Skill workflows with real % and no fake 100% bar', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Run /teamwork to audit the project', turnId: 't-wf' }, now)
    const pWf = handlePreToolUse(state, { tool: 'Skill', input: { skill: 'teamwork', args: 'audit project' } }, now)
    handlePostToolUse(state, pWf, { isError: false }, now)

    const pAg = handlePreToolUse(
      state,
      {
        tool: 'Agent',
        input: { description: 'Research competitor channels', subagent_type: 'general-purpose', run_in_background: true },
      },
      now,
    )
    handlePostToolUse(state, pAg, { isError: false, output: 'Async agent launched with agentId: async-ag-1' }, now)

    const pRead = handlePreToolUse(state, { tool: 'Read', agentId: 'async-ag-1', input: { file_path: 'C:\\proj\\notes.md' } }, now)
    handlePostToolUse(state, pRead, { isError: false }, now)

    handleTurnComplete(
      state,
      {
        turnId: 't-wf',
        reason: 'answer',
        answer: 'Launched the teamwork workflow and research helper in the background.',
        durationMs: 2000,
      },
      now,
    )

    const bg = collectView(buildViewModel(state, now))
    assert.match(bg.text, /⏳/)
    assert.match(bg.text, /Workflow: \/teamwork: audit project/)
    assert.match(bg.text, /1 agent working on Research competitor channels\. Now Research competitor channels is reading a file: notes\.md\./)
    assert.match(bg.text, /~\d+%/)
    assert.doesNotMatch(bg.text, /🎉/)
    assert.ok(!bg.imgs.some(i => i.alt === '100% done'))

    handleTurnStart(state, { text: '<task-notification><task-id>async-ag-1</task-id><status>completed</status></task-notification>', turnId: 't-wf-2' }, now + 5000)
    handleTurnComplete(state, { turnId: 't-wf-2', reason: 'answer', answer: 'Audit finished.', durationMs: 1000 }, now + 6000)

    const after = collectView(buildViewModel(state, now + 6000))
    assert.doesNotMatch(after.text, /Workflow: \/teamwork/)
    assert.match(after.text, /🎉/)
  })

  test('18. translates every status line into French when the user writes in French, keeping step names untouched', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'Bonjour, peux-tu vérifier le montage et exporter la vidéo finale ?', turnId: 't-fr' }, now)
    handleProgressTool(
      state,
      {
        title: 'Export final cut',
        steps: ['Check audio levels', 'Render MP4'],
        done: 1,
        doing: 2,
      },
      now,
    )

    const live = collectView(buildViewModel(state, now))
    assert.match(live.text, /Export final cut · étape 2 sur 2/)
    assert.match(live.text, /50%/)
    assert.match(live.text, /Détails/)

    handleTurnComplete(state, { turnId: 't-fr', reason: 'answer', answer: 'Tout est prêt.', durationMs: 12000 }, now + 12000)
    const done = collectView(buildViewModel(state, now + 12000))
    assert.match(done.text, /🎉 Export final cut · terminé 2\/2 étapes en 12s/)
    assert.match(done.text, /Revoir/)
  })

  test('19. translates status lines into Japanese when the user writes in Japanese', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'ビデオを書き出してください', turnId: 't-ja' }, now)
    handleProgressTool(
      state,
      {
        title: 'Render video',
        steps: ['Check audio', 'Export MP4'],
        done: 1,
        doing: 2,
      },
      now,
    )

    const live = collectView(buildViewModel(state, now))
    assert.match(live.text, /Render video · ステップ2\/2/)
    assert.match(live.text, /詳細/)
  })

  test('20. lights up Ultracode Super Mode with golden mascot and spark bar when /ultracode is invoked', () => {
    const now = Date.now()
    handleTurnStart(state, { text: '/ultracode build the entire release pipeline', turnId: 't-ultra' }, now)
    handleProgressTool(
      state,
      {
        title: 'Build release pipeline',
        steps: ['Plan architecture', 'Implement modules', 'Verify'],
        done: 1,
        doing: 2,
      },
      now,
    )

    const live = collectView(buildViewModel(state, now))
    assert.match(live.text, /⚡ ULTRACODE · SUPER MODE/)
    assert.ok(live.imgs.some(i => /Ultracode super mode/i.test(i.alt)))

    // Calling the Skill tool with ultracode on a normal prompt also activates it
    handleTurnStart(state, { text: ' Ship it ', turnId: 't-normal' }, now + 1000)
    const plain = collectView(buildViewModel(state, now + 1000))
    assert.doesNotMatch(plain.text, /ULTRACODE/)

    const pSkill = handlePreToolUse(state, { tool: 'Skill', input: { skill: 'ultracode' } }, now + 1000)
    handlePostToolUse(state, pSkill, { isError: false }, now + 1000)
    const viaSkill = collectView(buildViewModel(state, now + 1000))
    assert.match(viaSkill.text, /⚡ ULTRACODE · SUPER MODE/)
  })

  test('21. does NOT trigger Ultracode when the user only mentions the word ultracode in a question', () => {
    const now = Date.now()
    handleTurnStart(state, { text: 'why did the progress bar not show ultracode earlier?', turnId: 't-mention' }, now)
    const view = collectView(buildViewModel(state, now))
    assert.doesNotMatch(view.text, /⚡ ULTRACODE · SUPER MODE/)
  })

  test('22. parses ffmpeg Duration + time= progress when no frame total is known', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-ff-'))
    const logPath = join(tmp, 'ff.output')
    writeFileSync(
      logPath,
      'Input #0, mov,mp4, from "in.mp4":\n  Duration: 00:02:00.00, start: 0.000000, bitrate: 12000 kb/s\nframe= 1800 fps=60 time=00:01:00.00 bitrate=8000.0kbits/s speed=2.0x\n',
    )

    const now = Date.now()
    handleTurnStart(state, { text: 'Encode with ffmpeg', turnId: 't-ff' }, now)
    const p1 = handlePreToolUse(
      state,
      {
        tool: 'Bash',
        input: { command: 'ffmpeg -i in.mp4 out.mp4', description: 'Encode master MP4', run_in_background: true },
      },
      now,
    )
    handlePostToolUse(state, p1, { isError: false, output: `Command running in background with ID: bff. Output is being written to: ${logPath}` }, now)
    handleTurnComplete(state, { turnId: 't-ff', reason: 'answer', answer: 'Encoding.', durationMs: 1000 }, now)

    pollLiveState(state, now + 1000)
    const view = collectView(buildViewModel(state, now + 1000))
    assert.match(view.text, /50%/)
    assert.match(view.text, /60\/120/)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('23. keeps a multi-step render script alive when an intermediate ffmpeg pass prints muxing overhead', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-multi-'))
    const logPath = join(tmp, 'multi.output')
    writeFileSync(
      logPath,
      'Pass 1: cutting clip\nvideo:1200kB audio:100kB subtitle:0kB other streams:0kB global headers:0kB muxing overhead: 0.42%\nPass 2: rendering scenes 10/100\n',
    )

    const now = Date.now()
    handleTurnStart(state, { text: 'Run full build script', turnId: 't-multi' }, now)
    const p1 = handlePreToolUse(
      state,
      {
        tool: 'Bash',
        input: { command: 'node build_episode.mjs', description: 'Build full episode', run_in_background: true },
      },
      now,
    )
    handlePostToolUse(state, p1, { isError: false, output: `Command running in background with ID: bm. Output is being written to: ${logPath}` }, now)
    handleTurnComplete(state, { turnId: 't-multi', reason: 'answer', answer: 'Building.', durationMs: 1000 }, now)

    pollLiveState(state, now + 1000)
    const view = collectView(buildViewModel(state, now + 1000))
    assert.match(view.text, /⏳ Build full episode/)
    assert.match(view.text, /10%/)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('24. shows single-file ffmpeg muxing as done when muxing overhead is the final line', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-mux-'))
    const logPath = join(tmp, 'mux.output')
    writeFileSync(
      logPath,
      '  Duration: 00:01:00.00, start: 0.000000\nframe= 1800 time=00:01:00.00\nvideo:9000kB audio:500kB muxing overhead: 0.12%\n',
    )

    const now = Date.now()
    handleTurnStart(state, { text: 'Mux audio', turnId: 't-mux' }, now)
    const p1 = handlePreToolUse(
      state,
      {
        tool: 'Bash',
        input: { command: 'ffmpeg -i a.mp4 -i a.wav out.mp4', description: 'Mux master audio', run_in_background: true },
      },
      now,
    )
    handlePostToolUse(state, p1, { isError: false, output: `Command running in background with ID: bmux. Output is being written to: ${logPath}` }, now)
    handleTurnComplete(state, { turnId: 't-mux', reason: 'answer', answer: 'Muxing.', durationMs: 1000 }, now)

    pollLiveState(state, now + 1000)
    const view = collectView(buildViewModel(state, now + 1000))
    assert.doesNotMatch(view.text, /⏳/)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('25. Antigravity integration: syncs transcript.jsonl, task.md, subagents, and renders standalone HTML card', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-agy-'))
    const convId = '3c013280-e0ec-4ece-b242-714255d7056a'
    const convDir = join(tmp, 'brain', convId)
    const logsDir = join(convDir, '.system_generated', 'logs')
    mkdirSync(logsDir, { recursive: true })

    // Write task.md
    writeFileSync(
      join(convDir, 'task.md'),
      '# Task\n- [x] Inspect Claude Code plugin\n- [/] Build Antigravity sidecar & hooks\n- [ ] Run automated tests\n',
      'utf-8',
    )

    // Write transcript.jsonl
    const steps = [
      {
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: new Date().toISOString(),
        content: '<USER_REQUEST>\nadapt this progress tracker for antigravity\n</USER_REQUEST>',
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: new Date().toISOString(),
        content: 'I will port the plugin to Antigravity.',
        tool_calls: [
          {
            id: 'tc1',
            name: 'run_command',
            args: {
              CommandLine: '"node --version"',
              toolSummary: '"Check Node version"',
            },
          },
        ],
      },
      {
        step_index: 2,
        type: 'GENERIC',
        status: 'DONE',
        created_at: new Date().toISOString(),
        content: 'Command exited with code 0\nOutput:\nv24.18.0',
      },
    ]
    writeFileSync(join(logsDir, 'transcript.jsonl'), steps.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf-8')

    syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId })
    const vm = buildViewModel(state, Date.now())
    const { text } = collectView(vm)

    assert.equal(vm.mode, 'live')
    assert.match(text, /Adapt this progress tracker for antigravity/i)
    assert.match(text, /step 2 of 3/)
    assert.match(text, /Build Antigravity sidecar & hooks/)

    // Render standalone HTML widget for <agent-embed>
    const html = renderCardHtml(vm)
    assert.match(html, /<!DOCTYPE html>/)
    assert.match(html, /Adapt this progress tracker for antigravity/i)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('26. unwraps call_mcp_tool(progress) in transcript and ignores benign read_file ENOENT misses', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-agy-unwrap-'))
    const convId = 'a120c9b8-f078-491b-be24-c024b1bb4487'
    const logsDir = join(tmp, 'brain', convId, '.system_generated', 'logs')
    mkdirSync(logsDir, { recursive: true })
    const nowIso = new Date().toISOString()

    const steps = [
      {
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: nowIso,
        content: '<USER_REQUEST>\nRedo Short #2 with Blender and After Effects\n</USER_REQUEST>',
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: nowIso,
        content: 'Starting Short #2.',
        tool_calls: [
          {
            id: 'tc-p',
            name: 'call_mcp_tool',
            args: {
              ServerName: '"progress-tracker_progress-tracker"',
              ToolName: '"progress"',
              Arguments: JSON.stringify({
                title: 'Redo Remy Short 2',
                steps: ['Install BlenderMCP', 'Build 3D plates', 'Render demo'],
                done: 1,
                doing: 2,
              }),
            },
          },
          { id: 'r1', name: 'read_file', args: { Path: '"C:/missing1.png"' } },
          { id: 'r2', name: 'read_file', args: { Path: '"C:/missing2.png"' } },
          { id: 'r3', name: 'read_file', args: { Path: '"C:/missing3.png"' } },
          { id: 'r4', name: 'read_file', args: { Path: '"C:/missing4.png"' } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', created_at: nowIso, content: 'Progress updated.' },
      { step_index: 3, type: 'GENERIC', status: 'ERROR', error: 'file does not exist', created_at: nowIso, content: 'file does not exist' },
      { step_index: 4, type: 'GENERIC', status: 'ERROR', error: 'file does not exist', created_at: nowIso, content: 'file does not exist' },
      { step_index: 5, type: 'GENERIC', status: 'ERROR', error: 'file does not exist', created_at: nowIso, content: 'file does not exist' },
      { step_index: 6, type: 'GENERIC', status: 'ERROR', error: 'file does not exist', created_at: nowIso, content: 'file does not exist' },
    ]
    writeFileSync(join(logsDir, 'transcript.jsonl'), steps.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf-8')

    syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId })
    const vm = buildViewModel(state, Date.now())
    const { text } = collectView(vm)

    assert.equal(vm.isBig, false, '4 parallel read_file misses must NOT turn the card red')
    assert.equal(vm.mood, 'run')
    assert.match(text, /Redo Remy Short 2/)
    assert.match(text, /step 2 of 3/)
    assert.match(text, /33%/)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('27. PreInvocation hook injects <agent-embed> exactly once per chat (even if GENERIC read_file mentions progress-card.html)', async () => {
    const { execFileSync } = await import('node:child_process')
    const tmp = mkdtempSync(join(tmpdir(), 'pt-hook-'))
    const pluginData = join(tmp, 'plugin_data', 'progress-tracker')
    const convId = 'e518e733-fef7-4ee9-a0fd-ff2855851589'
    const convDir = join(tmp, 'brain', convId)
    const logsDir = join(convDir, '.system_generated', 'logs')
    mkdirSync(logsDir, { recursive: true })

    // Simulate Short #3: GENERIC step mentions progress-card.html from reading rules, but NO visible embed exists
    const trSteps = [
      { step_index: 0, type: 'USER_INPUT', status: 'DONE', created_at: new Date().toISOString(), content: '<USER_REQUEST>Build Short #3</USER_REQUEST>' },
      { step_index: 1, type: 'GENERIC', status: 'DONE', created_at: new Date().toISOString(), content: 'Rule mentions <agent-embed src=".../progress-card.html">' },
    ]
    writeFileSync(join(logsDir, 'transcript.jsonl'), trSteps.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf-8')

    const hookScript = fileURLToPath(new URL('../hooks/hook.mjs', import.meta.url))
    const env = { ...process.env, ANTIGRAVITY_APP_DATA_DIR: tmp, PLUGIN_DATA: pluginData }
    const stdinPayload = JSON.stringify({
      conversationId: convId,
      artifactDirectoryPath: convDir,
      lastUserInput: 'Build Short #3',
      invocationNum: 1,
    })

    // First PreInvocation MUST inject the single card
    const out1 = JSON.parse(execFileSync(process.execPath, [hookScript, 'PreInvocation'], { input: stdinPayload, env, encoding: 'utf-8' }))
    assert.ok(Array.isArray(out1.injectSteps) && out1.injectSteps.length === 1, 'First PreInvocation must inject 1 card')
    assert.match(out1.injectSteps[0].systemMessage.metadata.user_markdown, /<agent-embed src="file:\/\/\//)

    // Second PreInvocation in the same chat MUST NOT inject another card
    const out2 = JSON.parse(execFileSync(process.execPath, [hookScript, 'PreInvocation'], { input: stdinPayload, env, encoding: 'utf-8' }))
    assert.equal(out2.injectSteps, undefined, 'Second PreInvocation must never inject a duplicate card')

    // Stop hook MUST return { decision: "allow" } and transition state cleanly out of working mode
    const stopOut = JSON.parse(
      execFileSync(process.execPath, [hookScript, 'Stop'], {
        input: JSON.stringify({ conversationId: convId, artifactDirectoryPath: convDir, terminationReason: 'NO_TOOL_CALL' }),
        env,
        encoding: 'utf-8',
      }),
    )
    assert.equal(stopOut.decision, 'allow')

    rmSync(tmp, { recursive: true, force: true })
  })

  test('28. prevents duplicate keyFiles, preserves underscores in filenames, and never leaks completed step status by index', () => {
    // Underscores inside filenames must stay intact
    assert.equal(
      plainLine('Rendered `Remy_Short02_Box_v6.mp4` and ran `qc_v5e.py` with _italic_ note'),
      'Rendered Remy_Short02_Box_v6.mp4 and ran qc_v5e.py with italic note',
    )

    // Duplicate paths (even with mixed slashes/case) collapse to 1 entry
    const deduped = dedupeKeyFiles([
      { path: 'D:\\All my YTB videos\\shorts\\02_sankin_kotai\\SCRIPT.md', label: 'Short #2 Script v5e' },
      { path: 'd:/All my YTB videos/shorts/02_sankin_kotai/SCRIPT.md', label: 'Short #2 Script v5e' },
      { path: 'd:/All my YTB videos/shorts/02_sankin_kotai/storyboard.md', label: 'Short #2 Découpage v5e' },
      { path: 'D:\\All my YTB videos\\shorts\\02_sankin_kotai\\storyboard.md', label: 'Short #2 Découpage v5e' },
    ])
    assert.equal(deduped.length, 2)

    // Replacing a completed 3-step plan with a brand-new 3-step plan must NOT mark the new steps completed by index
    applyPlanCall(state, { steps: ['Old step A', 'Old step B', 'Old step C'] })
    state.plan.steps = state.plan.steps.map(s => ({ ...s, status: 'completed' }))
    applyPlanCall(state, { steps: ['Brand new step 1', 'Brand new step 2', 'Brand new step 3'] })
    assert.deepEqual(
      state.plan.steps.map(s => s.status),
      ['pending', 'pending', 'pending'],
    )
  })

  test('29. preserves multi-turn plan on follow-up turns, clears bgJobs on SYSTEM_MESSAGE, and stops <agent-embed> parroting', async () => {
    const { execFileSync } = await import('node:child_process')
    const tmp = mkdtempSync(join(tmpdir(), 'pt-multiturn-'))
    const pluginData = join(tmp, 'plugin_data', 'progress-tracker')
    const convId = 'f1234567-89ab-cdef-0123-456789abcdef'
    const convDir = join(tmp, 'brain', convId)
    const logsDir = join(convDir, '.system_generated', 'logs')
    mkdirSync(logsDir, { recursive: true })
    const nowIso = new Date().toISOString()

    const trSteps = [
      {
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: nowIso,
        content: '<USER_REQUEST>Build Short #3 with Blender 3D</USER_REQUEST>',
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: nowIso,
        content: 'Setting up 4-step Short #3 plan.',
        tool_calls: [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: '"progress-tracker_progress-tracker"',
              ToolName: '"progress"',
              Arguments: JSON.stringify({
                title: 'Build Remy Short #3 v12',
                steps: ['Audit plates', 'Render Blender 3D', 'Composite AE rigs', 'Run QC gates'],
                done: 1,
                doing: 2,
                pin: [
                  { path: 'D:/Remy/shorts/03/SCRIPT.md', label: 'Short #3 Script' },
                  { path: 'd:\\Remy\\shorts\\03\\SCRIPT.md', label: 'Short #3 Script' },
                ],
              }),
            },
          },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', created_at: nowIso, content: 'Progress updated.' },
      {
        step_index: 3,
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: nowIso,
        content: '<USER_REQUEST>Go for the recommended A</USER_REQUEST>',
      },
      {
        step_index: 4,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: nowIso,
        thinking: '**Rendering Blender 3D stages**\nLaunching headless Blender 5.2 render.',
        content: 'Mode: REMY\n\n<agent-embed src="file:///C:/progress-card.html"></agent-embed>\n[Progress Tracker](sidecar://progress-tracker/progress_card/)\nThinking & Current Action: Rendering `Remy_Short03_v12.mp4` in Blender 5.2.',
        tool_calls: [
          {
            name: 'run_command',
            args: {
              CommandLine: '"python run_blender.py"',
              toolSummary: '"Render Blender 5.2 stages"',
            },
          },
        ],
      },
      {
        step_index: 5,
        type: 'GENERIC',
        status: 'RUNNING',
        created_at: nowIso,
        content: `Tool is running as a background task with task id: ${convId}/task-5`,
      },
      {
        step_index: 6,
        type: 'SYSTEM_MESSAGE',
        status: 'DONE',
        created_at: nowIso,
        content: `<SYSTEM_MESSAGE>\nTask id "${convId}/task-5" finished with result:\nCommand exited with code 0.\n</SYSTEM_MESSAGE>`,
      },
      {
        step_index: 7,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: nowIso,
        thinking: '**Running QC verification**\nChecking loudness and safe zones.',
        content: 'Mode: REMY\n\n<agent-embed src="file:///C:/progress-card.html"></agent-embed>\nThinking & Current Action: Running `verify_demo.py` on `Remy_Short03_v12.mp4`.',
        tool_calls: [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: '"progress-tracker_progress-tracker"',
              ToolName: '"progress"',
              Arguments: JSON.stringify({ done: 3, doing: 4 }),
            },
          },
        ],
      },
      { step_index: 8, type: 'GENERIC', status: 'DONE', created_at: nowIso, content: 'Progress updated.' },
    ]
    writeFileSync(join(logsDir, 'transcript.jsonl'), trSteps.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf-8')

    syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId })
    assert.equal(state.bgJobs.length, 0, 'SYSTEM_MESSAGE task completion must purge finished task-5 from bgJobs')
    assert.equal(state.keyFiles.length, 1, 'Pinned files across turns must have zero duplicates')
    assert.equal(state.plan.steps.length, 4, 'Follow-up user reply must preserve the 4-step plan from Turn 1')

    const vm = buildViewModel(state, Date.now())
    assert.equal(vm.mode, 'live')
    assert.match(vm.title, /Build Remy Short #3 v12 · step 4 of 4/)
    assert.match(vm.thinking, /💭 Running QC verification/)
    assert.match(vm.said, /Remy_Short03_v12\.mp4/)
    assert.doesNotMatch(vm.said, /Mode:\s*REMY/i)

    // PreInvocation on a chat whose latest PLANNER_RESPONSE parroted <agent-embed> must emit a zero-UI model-only stop reminder
    const hookScript = fileURLToPath(new URL('../hooks/hook.mjs', import.meta.url))
    const env = { ...process.env, ANTIGRAVITY_APP_DATA_DIR: tmp, PLUGIN_DATA: pluginData }
    const hookOut = JSON.parse(
      execFileSync(process.execPath, [hookScript, 'PreInvocation'], {
        input: JSON.stringify({ conversationId: convId, artifactDirectoryPath: convDir, lastUserInput: '' }),
        env,
        encoding: 'utf-8',
      }),
    )
    assert.equal(hookOut.injectSteps?.length, 1)
    assert.equal(hookOut.injectSteps[0].systemMessage.metadata.user_markdown, '', 'Anti-parrot reminder must be invisible in chat UI')
    assert.match(hookOut.injectSteps[0].systemMessage.systemMessage, /Stop outputting <agent-embed>/i)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('30. enforces strict per-chat isolation so concurrent chats never overwrite each other', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-isolation-'))
    const oldAppData = process.env.ANTIGRAVITY_APP_DATA_DIR
    const oldConvEnv = process.env.ANTIGRAVITY_CONVERSATION_ID
    process.env.ANTIGRAVITY_APP_DATA_DIR = tmp
    process.env.ANTIGRAVITY_CONVERSATION_ID = '990ad9eb-e744-440a-b01a-6dc82060b40c'

    try {
      const chatA = 'a120c9b8-f078-491b-be24-c024b1bb4487'
      const chatB = 'e518e733-fef7-4ee9-a0fd-ff2855851589'
      mkdirSync(join(tmp, 'brain', chatA, '.system_generated', 'logs'), { recursive: true })
      mkdirSync(join(tmp, 'brain', chatB, '.system_generated', 'logs'), { recursive: true })

      // Chat A has a pending progress call; Chat B just ran a regular command more recently
      writeFileSync(
        join(tmp, 'brain', chatA, '.system_generated', 'logs', 'transcript.jsonl'),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: new Date().toISOString(),
          tool_calls: [{ name: 'call_mcp_tool', args: { ToolName: '"progress"', Arguments: '{"title":"Short #2"}' } }],
        }) + '\n',
      )
      writeFileSync(
        join(tmp, 'brain', chatB, '.system_generated', 'logs', 'transcript.jsonl'),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          created_at: new Date().toISOString(),
          tool_calls: [{ name: 'run_command', args: { CommandLine: '"echo hi"' } }],
        }) + '\n',
      )

      // Even though Chat B was written second and ANTIGRAVITY_CONVERSATION_ID points to 990ad9eb,
      // matchPendingMcpConversationId strictly matches Chat A (and never guesses Chat B or 990ad9eb)
      assert.equal(matchPendingMcpConversationId({ title: 'Short #2' }), chatA)
    } finally {
      if (oldAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR
      else process.env.ANTIGRAVITY_APP_DATA_DIR = oldAppData
      if (oldConvEnv === undefined) delete process.env.ANTIGRAVITY_CONVERSATION_ID
      else process.env.ANTIGRAVITY_CONVERSATION_ID = oldConvEnv
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('31. resets completed 100% plan when a brand-new task starts in the same chat and updates live % from tool calls', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-newtask-'))
    const convId = 'e518e733-fef7-4ee9-a0fd-ff2855851589'
    const logsDir = join(tmp, 'brain', convId, '.system_generated', 'logs')
    mkdirSync(logsDir, { recursive: true })
    const t0 = new Date(Date.now() - 120000).toISOString()
    const t1 = new Date(Date.now() - 10000).toISOString()

    // Simulate stale saved state from Task 1 (100% done)
    state.plan = {
      project: 'Upgrade Short 3 with Blender and AE',
      steps: [
        { content: 'Step 1', status: 'completed' },
        { content: 'Step 2', status: 'completed' },
        { content: 'Step 3', status: 'completed' },
      ],
      note: 'Finished v12',
      updatedAt: Date.now() - 100000,
    }

    const trSteps = [
      {
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: t0,
        content: '<USER_REQUEST>Upgrade Short 3 with Blender and AE</USER_REQUEST>',
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: t0,
        content: 'Starting 3-step upgrade.',
        tool_calls: [
          {
            name: 'call_mcp_tool',
            args: {
              ServerName: '"progress-tracker_progress-tracker"',
              ToolName: '"progress"',
              Arguments: JSON.stringify({
                title: 'Upgrade Short 3 with Blender and AE',
                steps: ['Step 1', 'Step 2', 'Step 3'],
                done: 3,
                doing: 4,
              }),
            },
          },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', created_at: t0, content: 'Progress updated.' },
      { step_index: 3, type: 'PLANNER_RESPONSE', status: 'DONE', created_at: t0, content: 'All 3 steps finished!' },
      // Brand-new Task 2 in the same chat WITHOUT calling progress({ steps }) yet:
      {
        step_index: 4,
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: t1,
        content: '<USER_REQUEST>Search on Pinterest and the web for Blender 3D + AE anime style workflows</USER_REQUEST>',
      },
      {
        step_index: 5,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: t1,
        thinking: '**Researching anime 3D workflows**\nChecking Pinterest and web articles.',
        content: 'Searching references now.',
        tool_calls: [
          { name: 'search_web', args: { query: '"blender 2.5d anime after effects workflow"' } },
          { name: 'read_file', args: { Path: '"D:/Remy/PLAYBOOK.md"' } },
          { name: 'search_web', args: { query: '"pinterest anime compositing breakdown"' } },
        ],
      },
      { step_index: 6, type: 'GENERIC', status: 'DONE', created_at: t1, content: 'Search result 1' },
      { step_index: 7, type: 'GENERIC', status: 'DONE', created_at: t1, content: 'File content' },
      { step_index: 8, type: 'GENERIC', status: 'DONE', created_at: t1, content: 'Search result 2' },
    ]
    writeFileSync(join(logsDir, 'transcript.jsonl'), trSteps.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf-8')

    syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId })
    const vm = buildViewModel(state, Date.now())

    assert.equal(state.plan.steps.length, 0, 'Completed 3/3 plan from Task 1 must NOT bleed into brand-new Task 2')
    assert.doesNotMatch(vm.title, /Upgrade Short 3/i, 'Old finished task title must be replaced immediately')
    assert.match(vm.title, /Search on Pinterest and the web/i)
    assert.equal(vm.mode, 'live')
    assert.ok(vm.barPct > 0 && vm.barPct < 100, `Expected live tool-call % between 1 and 99, got ${vm.barPct}%`)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('32. replaces bare "thinking" and "I\'m thinking through how to approach this." with a concrete 1-sentence explanation and disambiguated file actions', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-1sent-'))
    const convId = 'e518e733-fef7-4ee9-a0fd-ff2855851589'
    const logsDir = join(tmp, 'brain', convId, '.system_generated', 'logs')
    mkdirSync(logsDir, { recursive: true })

    const t0 = new Date().toISOString()
    const trSteps = [
      {
        step_index: 0,
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: t0,
        content: '<USER_REQUEST>her hand got a problem. and I want to see the entire umbrella flies. why is she walking backwards?</USER_REQUEST>',
      },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: t0,
        thinking:
          "I'm thinking through how to approach this.\n\n\nThe image reveals a sharp diagonal slash across the wrist, and the umbrella's missing shaft comes from the crop box in the rig script.\n\n\n",
        content: '',
        tool_calls: [
          { name: 'read_file', args: { Path: '"C:/Users/me/.gemini/config/plugins/antigravity-claude-settings/skills/colab-gpu-render/SKILL.md"', StartLine: 1, EndLine: 86 } },
          { name: 'read_file', args: { Path: '"C:/Users/me/.gemini/config/plugins/antigravity-claude-settings/skills/remy-prompt-workflow/SKILL.md"', StartLine: 1, EndLine: 26 } },
          { name: 'read_file', args: { Path: '"D:/Remy/shorts/03/QC_splits_100pct.jpg"' } },
          { name: 'read_file', args: { Path: '"D:/Remy/shorts/03/R2.png"' } },
          { name: 'read_file', args: { Path: '"D:/Remy/shorts/03/AE_R1_ArmRain/f_0001.png"' } },
        ],
      },
      { step_index: 2, type: 'GENERIC', status: 'DONE', created_at: t0, content: 'Skill 1' },
      { step_index: 3, type: 'GENERIC', status: 'DONE', created_at: t0, content: 'Skill 2' },
      { step_index: 4, type: 'GENERIC', status: 'DONE', created_at: t0, content: 'Img 1' },
      { step_index: 5, type: 'GENERIC', status: 'DONE', created_at: t0, content: 'Img 2' },
      { step_index: 6, type: 'GENERIC', status: 'DONE', created_at: t0, content: 'Img 3' },
    ]
    writeFileSync(join(logsDir, 'transcript.jsonl'), trSteps.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf-8')

    assert.equal(lastModelStepWasSilentToolBatch(tmp, convId), true, 'Silent tool-only batch should be detected')

    syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId })
    const vm = buildViewModel(state, Date.now())

    // 1. Subtitle under bar must NOT be bare "thinking · Xs"
    assert.doesNotMatch(vm.status, /^thinking\b/i)
    assert.match(vm.status, /Analyzing QC_splits_100pct\.jpg.*R2\.png.*AE_R1_ArmRain\/f_0001\.png/)

    // 2. Live bubble must NOT be boilerplate "I'm thinking through how to approach this."
    assert.ok(vm.liveBubble, 'Expected a single liveBubble')
    assert.doesNotMatch(vm.liveBubble.text, /thinking through how to approach this/i)
    assert.match(vm.liveBubble.text, /diagonal slash across the wrist|umbrella's missing shaft/i)

    // 3. Recent actions must disambiguate SKILL.md and numbered frames
    const actionTexts = (vm.cardDetails?.actions || []).map(a => a.text).join('\n')
    assert.doesNotMatch(actionTexts, /Reading file: SKILL\.md/)
    assert.match(actionTexts, /Loading skill: colab-gpu-render/)
    assert.match(actionTexts, /Loading skill: remy-prompt-workflow/)
    assert.match(actionTexts, /Inspecting image: AE_R1_ArmRain\/f_0001\.png/)

    // 4. Card HTML renders single bubble without stacking two bubbles
    const html = renderCardHtml(vm, { sidecarUrl: '', conversationId: convId })
    assert.doesNotMatch(html, /thinking through how to approach this/i)
    assert.match(html, /Analyzing QC_splits_100pct\.jpg/)

    rmSync(tmp, { recursive: true, force: true })
  })

  test('33. never creates stuck "reading a file" bgJob when read_file reads background-task text, and persists UI chat focus', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-nobg-'))
    const prevPluginData = process.env.PLUGIN_DATA
    process.env.PLUGIN_DATA = join(tmp, 'plugin_data')
    try {
      const convId = '3c013280-e0ec-4ece-b242-714255d7056a'
      const logsDir = join(tmp, 'brain', convId, '.system_generated', 'logs')
      mkdirSync(logsDir, { recursive: true })
      const t0 = new Date().toISOString()

      const trSteps = [
        {
          step_index: 0,
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: t0,
          content: '<USER_REQUEST>Fix the tracker</USER_REQUEST>',
        },
        {
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: t0,
          content: 'Inspecting progress.test.mjs to check fixtures.',
          tool_calls: [{ name: 'read_file', args: { Path: '"C:/plugins/progress-tracker/tests/progress.test.mjs"' } }],
        },
        {
          step_index: 2,
          type: 'GENERIC',
          status: 'DONE',
          created_at: t0,
          // Exact file content that previously tricked handlePostToolUse into creating a fake bgJob!
          content: 'Showing lines 1035-1045:\n1041: content: `Tool is running as a background task with task id: ${convId}/task-5`',
        },
        {
          step_index: 3,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: t0,
          content: 'All done and verified.',
          tool_calls: [],
        },
      ]
      writeFileSync(join(logsDir, 'transcript.jsonl'), trSteps.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf-8')

      syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId })
      const vm = buildViewModel(state, Date.now())

      assert.equal(state.bgJobs.length, 0, 'read_file must NEVER create a stuck background job')
      assert.notEqual(vm.mode, 'background', 'Completed turn must NOT remain stuck in blue background running state')
      assert.equal(vm.mode, 'review')

      // Verify UI chat focus persistence + embed beacon script
      recordUiFocus(convId, 'mount', 123456)
      const focused = readUiFocus()
      assert.equal(focused?.id, convId)
      assert.equal(focused?.source, 'mount')

      const embedHtml = renderCardHtml(vm, { sidecarUrl: 'http://127.0.0.1:61801', conversationId: convId })
      assert.match(embedHtml, /mount=1/)
      assert.match(embedHtml, /visible=1/)
    } finally {
      if (prevPluginData === undefined) delete process.env.PLUGIN_DATA
      else process.env.PLUGIN_DATA = prevPluginData
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('34. links manual 0% renders to live bgJob frame progress, deduplicates (+1 more), strips Mode: REMY summary, and finishes linked renders on task exit', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-bg-render-link-'))
    try {
      const logPath = join(tmp, 'task-723.log')
      writeFileSync(logPath, '=== Single-Pass Master Render (1755 frames) ===\nframe 0/1755\nframe 1200/1755\n', 'utf-8')
      const now = Date.now()

      handleTurnStart(state, { text: 'Rebuild Remy Short 2 v7', turnId: 't-s2' }, now - 24 * 60_000)
      handleProgressTool(
        state,
        {
          title: 'Rebuild Remy Short 2 v7 with Blender and AE',
          steps: ['Step 1', 'Step 2', 'Step 3', 'Step 4', 'Polish final shot grounding and export v7 video'],
          done: 4,
          doing: 5,
          renders: [{ id: 'v7_master', label: 'Short #2 v7 Master Render + QC (1,755 frames)', status: 'running', done: 0, total: 1755 }],
        },
        now - 24 * 60_000,
      )

      const pCmd = handlePreToolUse(
        state,
        {
          tool: 'run_command',
          input: {
            CommandLine: 'python -I shorts/02_sankin_kotai/tools_v7/run_v7_full_export_and_qc.py',
            toolSummary: 'Render v7 master MP4, demo, 1755-frame audit, and full earshot critique',
          },
        },
        now - 24 * 60_000,
      )
      handlePostToolUse(
        state,
        pCmd,
        {
          isError: false,
          output: `Created At: 2026-11-11T16:52:59+01:00\nTool is running as a background task with task id: conv/task-723\nTask logs are available at: file:///${logPath.replace(/\\/g, '/')}`,
        },
        now - 24 * 60_000,
      )
      handleTurnComplete(
        state,
        {
          turnId: 't-s2',
          reason: 'answer',
          answer: 'Mode: REMY\n\nLaunched single-pass v7 master render and 1,755-frame face-overlap audit.',
          durationMs: 120_000,
        },
        now - 23 * 60_000,
      )

      pollLiveState(state, now)
      const bgVm = buildViewModel(state, now)
      assert.equal(bgVm.mode, 'background')
      assert.equal(bgVm.barPct, 68, 'Bar must show 68% (1200/1755), NEVER be shadowed by 0% manual render placeholder')
      assert.doesNotMatch(bgVm.head, /\(\+1 more\)/, 'Linked manual render + bgJob must not duplicate as (+1 more)')
      assert.equal(bgVm.lines.length, 1, 'Linked manual render + bgJob must render as a single unified bullet')
      assert.match(bgVm.lines[0], /Short #2 v7 Master Render \+ QC \(1,755 frames\) · 1200\/1755/)
      assert.doesNotMatch(bgVm.lastSummary, /Mode:\s*REMY/i, 'Last update must strip Mode: REMY header')
      assert.match(bgVm.lastSummary, /Launched single-pass v7 master render/)

      // When task-723 finishes via SYSTEM_MESSAGE (or log exit), BOTH bgJob and manual render must complete cleanly
      handleTurnStart(
        state,
        { text: '<SYSTEM_MESSAGE>Task id "conv/task-723" failed with exit code 1.</SYSTEM_MESSAGE>', turnId: 't-wake' },
        now + 1000,
      )
      assert.equal(state.bgJobs.length, 0, 'Ended task-723 must be removed from bgJobs')
      assert.equal(state.renders[0].status, 'done', 'Linked manual render must automatically mark done so it never stays stuck at 0%')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('35. App restart clears impossible pre-restart working & background states into paused, then resumes live on new turn', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-restart-'))
    const prevPluginData = process.env.PLUGIN_DATA
    const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR
    try {
      const pluginData = join(tmp, 'plugin_data', 'progress-tracker')
      process.env.PLUGIN_DATA = pluginData
      process.env.ANTIGRAVITY_APP_DATA_DIR = tmp
      const convId = '3c013280-e0ec-4ece-b242-714255d7056a'
      const convDir = join(tmp, 'brain', convId)
      const logsDir = join(convDir, '.system_generated', 'logs')
      const swarmDir = join(convDir, '.system_generated', 'swarm')
      mkdirSync(logsDir, { recursive: true })
      mkdirSync(swarmDir, { recursive: true })

      // Verify ensureServerSession preserves bootAt across sidecar + mcp + hook while host PID is alive,
      // and resets bootAt when host PID is gone/changed.
      const boot0 = ensureServerSession(process.pid, 1_700_000_000_000, 'sidecar')
      assert.equal(boot0, 1_700_000_000_000)
      assert.equal(ensureServerSession(process.pid + 99999, 1_700_000_050_000, 'mcp'), boot0, 'MCP under separate parent PID must preserve bootAt while sidecar host PID is alive')
      assert.equal(ensureServerSession(process.pid + 88888, 1_700_000_060_000, 'hook'), boot0, 'Hook under separate parent PID must preserve bootAt while sidecar host PID is alive')
      const bootAfterRestart = ensureServerSession(999_999_991, 1_700_000_200_000, 'sidecar')
      assert.equal(bootAfterRestart, 1_700_000_200_000, 'Changed sidecar parent PID must record fresh app boot timestamp')
      writeFileSync(join(pluginData, 'server-session.json'), JSON.stringify({ sidecarPpid: 0, mcpPpid: 0, bootAt: 1_700_000_200_000 }), 'utf-8')
      assert.equal(ensureServerSession(999_999_992, 1_700_000_250_000, 'hook'), 1_700_000_200_000, 'Hook must not overwrite bootAt when host PIDs are unanchored')

      // Pre-restart conversation stopped mid-turn (no Stop hook, no final PLANNER_RESPONSE, background command + swarm worker running)
      const tPreBoot = Date.now() - 120_000
      const tBoot = Date.now() - 30_000
      writeFileSync(
        join(swarmDir, 'members.json'),
        JSON.stringify({
          members: {
            'worker-1': { conversation_id: 'aaaa1111-2222-3333-4444-555566667777', role: 'worker', wake_mode: 'working' },
          },
        }),
        'utf-8',
      )
      const preLines = [
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: new Date(tPreBoot - 15_000).toISOString(),
          content: '<USER_REQUEST>Center the mascot next to the bar</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(tPreBoot - 10_000).toISOString(),
          content: 'Running render in background before restart.',
          tool_calls: [
            {
              name: 'run_command',
              args: { CommandLine: '"python render.py"', toolSummary: '"Render scene"' },
            },
          ],
        }),
        JSON.stringify({
          step_index: 2,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'RUNNING',
          created_at: new Date(tPreBoot - 9_000).toISOString(),
          content: 'Tool is running as a background task with task id: conv/task-55',
        }),
      ]
      writeFileSync(join(logsDir, 'transcript.jsonl'), preLines.join('\n') + '\n', 'utf-8')

      const state = createInitialState()
      state._directPlan = {
        plan: { project: 'Center the mascot next to the bar', steps: [], note: '', updatedAt: tPreBoot - 12_000 },
        renders: [{ id: 'r1', label: 'Scene render', status: 'running', done: 40, total: 100, startedAt: tPreBoot - 12_000 }],
        at: tPreBoot - 12_000,
        userIdx: 0,
      }

      syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId, serverBootAt: tBoot })
      const vmAfterRestart = buildViewModel(state, Date.now())
      assert.equal(state.activity.isWorking, false, 'Pre-restart mid-turn chat must NOT stay working after app restart')
      assert.equal(state.bgJobs.length, 0, 'Pre-restart bgJobs must be cleared on app restart')
      assert.ok(state.renders.every(r => r.status !== 'running'), 'Pre-restart renders must not stay running')
      assert.ok(state.agents.every(a => a.status !== 'running'), 'Pre-restart swarm/subagent workers must not stay running')
      assert.equal(vmAfterRestart.mode, 'review', 'Interrupted pre-restart chat must show review (paused), never live or background')
      assert.equal(vmAfterRestart.outcome, 'paused')
      assert.match(vmAfterRestart.pctLabel, /0% · ready to continue/)

      // When user sends a new post-restart message (even accompanied by Antigravity's queued server-restart SYSTEM_MESSAGE), it resumes live!
      const tPostBoot = Date.now() - 2_000
      const postLines = [
        ...preLines,
        JSON.stringify({
          step_index: 3,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: new Date(tPostBoot).toISOString(),
          content: '<USER_REQUEST>Continue what you were doing</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 4,
          source: 'SYSTEM',
          type: 'SYSTEM_MESSAGE',
          status: 'DONE',
          created_at: new Date(tPostBoot).toISOString(),
          content:
            '<SYSTEM_MESSAGE>\n[Message] sender=system content=[Notice] All your subagents and background tasks have been stopped due to server restart.\n</SYSTEM_MESSAGE>',
        }),
        JSON.stringify({
          step_index: 5,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(tPostBoot + 500).toISOString(),
          content: 'Running the regression test suite.',
          tool_calls: [{ name: 'read_file', args: { Path: '"tests/progress.test.mjs"' } }],
        }),
      ]
      writeFileSync(join(logsDir, 'transcript.jsonl'), postLines.join('\n') + '\n', 'utf-8')

      syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId, serverBootAt: tBoot })
      const vmResumed = buildViewModel(state, Date.now())
      assert.equal(vmResumed.mode, 'live', 'Post-restart turn must immediately resume live mode')
      assert.equal(state.bgJobs.length, 0, 'Pre-restart bgJob must remain purged')
    } finally {
      if (prevPluginData === undefined) delete process.env.PLUGIN_DATA
      else process.env.PLUGIN_DATA = prevPluginData
      if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR
      else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('36. Subagent transcripts are excluded from user chat selection and PreInvocation never hijacks ui-focus', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-subfilter-'))
    const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR
    try {
      process.env.ANTIGRAVITY_APP_DATA_DIR = tmp
      const userCid = 'a120c9b8-f078-491b-be24-c024b1bb4487'
      const subCid = '98d3ff21-0d21-404c-a3e5-8825b3b5cb3b'
      const userLogs = join(tmp, 'brain', userCid, '.system_generated', 'logs')
      const subLogs = join(tmp, 'brain', subCid, '.system_generated', 'logs')
      mkdirSync(userLogs, { recursive: true })
      mkdirSync(subLogs, { recursive: true })

      writeFileSync(
        join(userLogs, 'transcript.jsonl'),
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: new Date(Date.now() - 10_000).toISOString(),
          content: '<USER_REQUEST>Redo Short #2</USER_REQUEST>',
        }) + '\n',
        'utf-8',
      )
      // Subagent transcript has newer mtime, but source is AGENT / SYSTEM (no USER_EXPLICIT)
      writeFileSync(
        join(subLogs, 'transcript.jsonl'),
        JSON.stringify({
          step_index: 0,
          source: 'AGENT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: new Date().toISOString(),
          content: 'Please paint a clean 5-finger dainty hand onto ref_R1_2k_wrist_blank.png',
        }) + '\n',
        'utf-8',
      )

      assert.equal(isUserConversation(tmp, userCid), true, 'Real user conversation must be recognized')
      assert.equal(isUserConversation(tmp, subCid), false, 'Subagent transcript must NOT be treated as a user conversation')
      assert.equal(resolveActiveConversationId(''), userCid, 'Fallback active conversation resolver must skip subagent transcripts')

      const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
      const hookSrc = readFileSync(join(pluginRoot, 'hooks', 'hook.mjs'), 'utf-8')
      assert.doesNotMatch(hookSrc, /recordUiFocus/, 'hook.mjs must never write ui-focus.json during background hooks')
      const appSrc = readFileSync(join(pluginRoot, 'sidecars', 'progress_card', 'app.js'), 'utf-8')
      assert.match(appSrc, /function getHostConvId\(\)/, 'sidecar app.js must preserve per-pane host conversationId')
    } finally {
      if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR
      else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('37. Pixel mascot is centered side-by-side with the progress bar inside .pt-hero-row across live, background, and review modes', () => {
    const now = Date.now()
    const state = createInitialState()
    handleTurnStart(state, { text: 'Center the mascot next to the progress bar', turnId: 't-hero' }, now - 5000)
    handleProgressTool(
      state,
      {
        title: 'Center mascot beside bar',
        steps: ['Align hero row', 'Stack body notes below'],
        doing: 2,
        note: 'Verifying mascot alignment',
      },
      now - 2000,
    )
    const liveVm = buildViewModel(state, now)
    const liveHtml = renderCardHtml(liveVm, { conversationId: '3c013280-e0ec-4ece-b242-714255d7056a' })
    assert.match(liveHtml, /\.pt-hero-row\s*\{[^}]*align-items:\s*center/s)
    assert.match(liveHtml, /\.pt-bar-row\s*\{[^}]*flex-wrap:\s*nowrap/s)
    assert.match(liveHtml, /<div class="pt-hero-row">[\s\S]*?<div class="pt-mascot\b/s)
    assert.match(liveHtml, /pt-body-stack[\s\S]*?pt-body-review/)

    const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
    const sidecarAppJs = readFileSync(join(pluginRoot, 'sidecars', 'progress_card', 'app.js'), 'utf-8')
    const sidecarCss = readFileSync(join(pluginRoot, 'sidecars', 'progress_card', 'styles.css'), 'utf-8')
    assert.match(sidecarAppJs, /pt-hero-row/)
    assert.match(sidecarAppJs, /pt-body-stack/)
    assert.match(sidecarCss, /\.pt-hero-row\s*\{[^}]*align-items:\s*center/s)
    assert.match(sidecarCss, /\.pt-bar-wrap\s*\{[^}]*flex-wrap:\s*nowrap/s)
  })

  test('38. Never stays in idle/review while thinking on a new or continuing turn, and removes extra switcher task pills', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-thinking-'))
    const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR
    try {
      process.env.ANTIGRAVITY_APP_DATA_DIR = tmp
      const convId = 'a120c9b8-f078-491b-be24-c024b1bb4487'
      const logsDir = join(tmp, 'brain', convId, '.system_generated', 'logs')
      const convDbDir = join(tmp, 'conversations')
      mkdirSync(logsDir, { recursive: true })
      mkdirSync(convDbDir, { recursive: true })

      const tPrev = Date.now() - 120_000
      const finishedLines = [
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: new Date(tPrev - 20_000).toISOString(),
          content: '<USER_REQUEST>Fix restart state</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(tPrev).toISOString(),
          content: 'All fixes deployed.',
          tool_calls: [],
        }),
      ]
      writeFileSync(join(logsDir, 'transcript.jsonl'), finishedLines.join('\n') + '\n', 'utf-8')

      const state = createInitialState()
      // User dismissed review earlier -> state would be 'idle' if not thinking
      state.reviewHidden = true
      syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId, serverBootAt: tPrev - 60_000 })
      assert.equal(buildViewModel(state, Date.now()).mode, 'idle', 'Baseline before new prompt is idle when reviewHidden')

      // Now user sends a new message and Antigravity enters "Thinking >" via PreInvocation BEFORE transcript.jsonl flushes step 2
      const tThink = Date.now() - 4_000
      state._hookInvocation = {
        at: tThink,
        stepCount: 2,
        userInput: '<USER_REQUEST>Center the hand rig and render Short #2 v8</USER_REQUEST>',
      }
      writeFileSync(join(convDbDir, `${convId}.db-wal`), 'streaming-thought-tokens', 'utf-8')

      syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId, serverBootAt: tPrev - 60_000 })
      const vmThinking = buildViewModel(state, Date.now())
      assert.equal(vmThinking.mode, 'live', 'Must immediately switch out of idle/review into live while Thinking >')
      assert.equal(vmThinking.mood, 'run', 'Mascot must be running (never sleeping z) while Thinking >')
      assert.match(vmThinking.title, /Center the hand rig/i)
      assert.match(vmThinking.status, /Getting started/i)

      // Mid-turn thinking after GENERIC tool results keeps live state fresh via .db-wal with descriptive 1-sentence action
      const midTurnLines = [
        ...finishedLines,
        JSON.stringify({
          step_index: 2,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: new Date(tThink).toISOString(),
          content: '<USER_REQUEST>Center the hand rig and render Short #2 v8</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 3,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(tThink + 1_000).toISOString(),
          content: 'Inspecting rig script.',
          tool_calls: [{ name: 'read_file', args: { Path: '"D:/Remy/build_v8.py"' } }],
        }),
        JSON.stringify({
          step_index: 4,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: new Date(tThink + 1_500).toISOString(),
          content: 'Showing lines 1-50',
        }),
      ]
      writeFileSync(join(logsDir, 'transcript.jsonl'), midTurnLines.join('\n') + '\n', 'utf-8')
      syncFromAntigravity(state, { appDataDir: tmp, conversationId: convId, serverBootAt: tPrev - 60_000 })
      const vmMidThink = buildViewModel(state, Date.now())
      assert.equal(vmMidThink.mode, 'live')
      assert.match(vmMidThink.status, /Analyzing (after reading )?build_v8\.py/i)

      // Verify all extra switcher task pills were removed so only the active chat card renders
      const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
      const sidecarAppJs = readFileSync(join(pluginRoot, 'sidecars', 'progress_card', 'app.js'), 'utf-8')
      assert.doesNotMatch(sidecarAppJs, /renderChatSwitcher|pt-switcher|manualConvId/, 'Extra switcher task pills must be removed')
    } finally {
      if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR
      else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('39. Locks full 320x18 progress bar width and thickness in background and live modes even with long status text', () => {
    const now = Date.now()
    const state = createInitialState()
    state.bgJobs = [
      {
        id: 'task-1201',
        kind: 'command',
        label: 'Run v8 subtitle and safe-zone audit',
        startedAt: now - 534_000,
        lastOutputAt: now - 523_000,
      },
    ]
    const vm = buildViewModel(state, now)
    assert.equal(vm.mode, 'background')
    assert.match(vm.leftText, /first run of this kind, no % yet/i)
    assert.match(vm.barSvg, /width="320"\s+height="18"\s+preserveAspectRatio="none"/)

    const html = renderCardHtml(vm, { sidecarUrl: 'http://127.0.0.1:61276', conversationId: 'a120c9b8-f078-491b-be24-c024b1bb4487' })
    assert.match(html, /flex:\s*1\s+1\s+0%/)
    assert.match(html, /height:\s*18px/)
    assert.match(html, /\.pt-bar-row\s*\{[^}]*flex-wrap:\s*nowrap/s)

    const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
    const sidecarCss = readFileSync(join(pluginRoot, 'sidecars', 'progress_card', 'styles.css'), 'utf-8')
    assert.match(sidecarCss, /flex:\s*1\s+1\s+0%/)
    assert.match(sidecarCss, /\.pt-hero-main\s+\.pt-bar\s+svg\s*\{[^}]*height:\s*18px/s)
    assert.match(sidecarCss, /\.pt-bar-wrap\s*\{[^}]*flex-wrap:\s*nowrap/s)
  })

  test('40. Clicking X (unpinFile) and Clear all permanently dismiss pinned files across transcript replay, and file cards render tail-first paths & type badges', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-unpin-'))
    const prevAppData = process.env.ANTIGRAVITY_APP_DATA_DIR
    try {
      process.env.ANTIGRAVITY_APP_DATA_DIR = tmp
      const convId = '3c013280-e0ec-4ece-b242-714255d7056a'
      const logsDir = join(tmp, 'brain', convId, '.system_generated', 'logs')
      mkdirSync(logsDir, { recursive: true })

      const tPin = Date.now() - 60_000
      const lines = [
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: new Date(tPin - 2000).toISOString(),
          content: '<USER_REQUEST>Pin files and test X button</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(tPin).toISOString(),
          content: 'Pinning deliverables.',
          tool_calls: [
            {
              name: 'call_mcp_tool',
              args: {
                ServerName: '"progress-tracker_progress-tracker"',
                ToolName: '"progress"',
                Arguments: JSON.stringify({
                  title: 'Test unpin',
                  pin: [
                    { path: 'C:/Users/me/.gemini/config/plugins/progress-tracker/core/tracker.mjs', label: 'Tracker Engine' },
                    { path: 'C:/Users/me/.gemini/antigravity/brain/3c013280/demo.mp4', label: 'Demo Output' },
                    { path: 'C:/Users/me/.gemini/config/plugins/progress-tracker', label: 'Progress Tracker Plugin' },
                  ],
                }),
              },
            },
          ],
        }),
        JSON.stringify({
          step_index: 2,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: new Date(tPin + 500).toISOString(),
          content: 'Progress updated.',
        }),
        JSON.stringify({
          step_index: 3,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(tPin + 1000).toISOString(),
          content: 'All pinned.',
          tool_calls: [],
        }),
      ]
      writeFileSync(join(logsDir, 'transcript.jsonl'), lines.join('\n') + '\n', 'utf-8')

      const st = createInitialState()
      syncFromAntigravity(st, { appDataDir: tmp, conversationId: convId, serverBootAt: tPin - 10_000 })
      const vmBefore = buildViewModel(st, Date.now())
      assert.equal(vmBefore.keyFiles.length, 3)

      // Verify tail-first paths & file-type badges (no useless C:\Users\me\.gemini\... right-truncation)
      const trackerCard = vmBefore.keyFiles.find(f => f.title === 'Tracker Engine')
      assert.ok(trackerCard)
      assert.equal(trackerCard.badge, 'MJS')
      assert.equal(trackerCard.kind, 'code')
      assert.match(trackerCard.tailPath, /progress-tracker[\\/]core[\\/]tracker\.mjs$/)

      const demoCard = vmBefore.keyFiles.find(f => f.title === 'Demo Output')
      assert.ok(demoCard)
      assert.equal(demoCard.badge, 'MP4')
      assert.equal(demoCard.kind, 'video')

      // Click X with Windows backslashes even though MCP pinned forward slashes
      const tUnpin = Date.now()
      unpinFileInState(st, 'C:\\Users\\me\\.gemini\\antigravity\\brain\\3c013280\\demo.mp4', tUnpin)
      // Re-run syncFromAntigravity (simulating immediate main.mjs sync + 900ms poll)
      syncFromAntigravity(st, { appDataDir: tmp, conversationId: convId, serverBootAt: tPin - 10_000 })
      const vmAfterX = buildViewModel(st, Date.now())
      assert.equal(vmAfterX.keyFiles.length, 2, 'Unpinned file must NOT resurrect on syncFromAntigravity replay')
      assert.ok(!vmAfterX.keyFiles.some(f => f.title === 'Demo Output'))

      // If agent explicitly re-pins the file in a NEW step after tUnpin, it appears again
      const tRepin = tUnpin + 5000
      const repinLines = [
        ...lines,
        JSON.stringify({
          step_index: 4,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: new Date(tRepin - 1000).toISOString(),
          content: '<USER_REQUEST>Pin new demo</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 5,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: new Date(tRepin).toISOString(),
          content: 'Pinning fresh demo.',
          tool_calls: [
            {
              name: 'call_mcp_tool',
              args: {
                ServerName: '"progress-tracker_progress-tracker"',
                ToolName: '"progress"',
                Arguments: JSON.stringify({
                  pin: { path: 'C:/Users/me/.gemini/antigravity/brain/3c013280/demo.mp4', label: 'Demo Output v2' },
                }),
              },
            },
          ],
        }),
      ]
      writeFileSync(join(logsDir, 'transcript.jsonl'), repinLines.join('\n') + '\n', 'utf-8')
      syncFromAntigravity(st, { appDataDir: tmp, conversationId: convId, serverBootAt: tPin - 10_000 })
      const vmRepinned = buildViewModel(st, tRepin + 1000)
      assert.ok(vmRepinned.keyFiles.some(f => f.title === 'Demo Output v2'))

      // Click "Clear all" ('*') and confirm all pins stay cleared across syncFromAntigravity
      unpinFileInState(st, '*', tRepin + 2000)
      syncFromAntigravity(st, { appDataDir: tmp, conversationId: convId, serverBootAt: tPin - 10_000 })
      const vmCleared = buildViewModel(st, tRepin + 3000)
      assert.equal(vmCleared.keyFiles.length, 0, 'Clear all must keep historical pins dismissed across sync')

      // Verify UI markup renders .pt-file-card, .pt-file-badge, and Clear all
      const cardHtml = renderCardHtml(vmBefore, { sidecarUrl: 'http://127.0.0.1:62437', conversationId: convId })
      assert.match(cardHtml, /pt-file-card/)
      assert.match(cardHtml, /pt-file-badge\.is-code/)
      assert.match(cardHtml, /"badge":"MJS"/)
      assert.match(cardHtml, /Clear all/)
    } finally {
      if (prevAppData === undefined) delete process.env.ANTIGRAVITY_APP_DATA_DIR
      else process.env.ANTIGRAVITY_APP_DATA_DIR = prevAppData
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('41. v0.27.1: zone-diffed DOM updates and pointerdown locks prevent button blinking and dropped clicks', () => {
    const appJs = readFileSync(new URL('../sidecars/progress_card/app.js', import.meta.url), 'utf-8')
    const stylesCss = readFileSync(new URL('../sidecars/progress_card/styles.css', import.meta.url), 'utf-8')
    const mainMjs = readFileSync(new URL('../sidecars/progress_card/main.mjs', import.meta.url), 'utf-8')

    // 1. Zone-diffed slots ensure #pt-zone-files never unmounts when live status ticks
    assert.match(appJs, /function setZoneHtml\(id,\s*html\)/)
    assert.match(appJs, /id="pt-zone-files"/)
    assert.doesNotMatch(appJs, /setInterval\(\(\)\s*=>\s*pollState\(\),\s*900\)/)

    // 2. Pointer-down lock defers background poll renders while user is clicking + pointerup fallback guarantees 1st click
    assert.match(appJs, /if \(!opts\.immediate && pointerDownAt > 0/)
    assert.match(appJs, /function activateButton\(btn\)/)
    assert.match(appJs, /pendingFocusTimer = setTimeout/)

    // 3. Button children have pointer-events: none and user-select: none, and opacity dimming blink is gone
    assert.match(stylesCss, /\.pt-icon-btn \*[\s\S]*pointer-events:\s*none/)
    assert.doesNotMatch(stylesCss, /opacity:\s*0\.78/)
    assert.match(mainMjs, /uiVersion:\s*'1\.0\.0'/)

    // 4. Inline <agent-embed> card also uses zone-diffed #pt-zone-files and pointerDownUntil guard
    const st = createInitialState()
    const vm = buildViewModel(st, Date.now())
    const cardHtml = renderCardHtml(vm, { sidecarUrl: 'http://127.0.0.1:52156', conversationId: '3c013280-e0ec-4ece-b242-714255d7056a' })
    assert.match(cardHtml, /pt-zone-files/)
    assert.match(cardHtml, /pointerDownUntil/)
    assert.doesNotMatch(cardHtml, /\['pointerdown',\s*'mouseenter',\s*'focus'\]/)
  })

  test('42. v0.28.0: single-line header row above .pt-hero-row, 28x18 mascot viewBox aligned with bar, stepStrip & timeMeta', () => {
    const now = Date.now()
    const st = createInitialState()
    handleTurnStart(st, { text: 'Remaking Remy Short #2 with Blender + AE', turnId: 't-head' }, now - 30000)
    handleProgressTool(
      st,
      {
        title: 'Remaking Remy Short #2 with Blender + AE and very long suffix',
        steps: ['Audit footage', 'Build Blender stage', 'Animate AE rig', 'Final mix'],
        doing: 3,
        done: 2,
        note: 'Checking rig markers',
      },
      now - 5000,
    )
    const vm = buildViewModel(st, now)
    assert.equal(vm.mode, 'live')
    assert.match(vm.mascotSvg, /viewBox="0 0 28 18"/)
    assert.ok(vm.timeMeta && vm.timeMeta.includes('30s'))
    assert.ok(Array.isArray(vm.stepStrip) && vm.stepStrip.length >= 2)
    assert.ok(vm.stepStrip.some(s => s.state === 'done' && s.label.startsWith('✔')))
    assert.ok(vm.stepStrip.some(s => s.state === 'now' && s.label.startsWith('▶')))

    const html = renderCardHtml(vm, { conversationId: '3c013280-e0ec-4ece-b242-714255d7056a' })
    const headIdx = html.indexOf('<div class="pt-head-row">')
    const heroIdx = html.indexOf('<div class="pt-hero-row">')
    assert.ok(headIdx > 0 && heroIdx > headIdx)
    assert.match(html, /class="pt-step-strip"/)

    const stylesCss = readFileSync(new URL('../sidecars/progress_card/styles.css', import.meta.url), 'utf-8')
    assert.match(stylesCss, /\.pt-title\s*\{[^}]*white-space:\s*nowrap/s)
    assert.match(stylesCss, /\.pt-title\s*\{[^}]*text-overflow:\s*ellipsis/s)
    assert.match(stylesCss, /\.pt-peer-card\s*\{/)
  })

  test('43. v0.28.0: dedicated Claude Code progress bar (claudeBar) tracks ask_claude and syncs claude-bridge-live.json', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-claude-live-'))
    const liveFile = join(tmp, 'claude-bridge-live.json')
    const prevEnv = process.env.AGY_CLAUDE_LIVE_PATH
    const prevSess = process.env.AGY_CLAUDE_SESSION_LIVE_PATH
    process.env.AGY_CLAUDE_LIVE_PATH = liveFile
    process.env.AGY_CLAUDE_SESSION_LIVE_PATH = join(tmp, 'no-session.json')
    try {
      const now = Date.now()
      const st = createInitialState()
      handleTurnStart(st, { text: 'Ask Claude to review Premiere markers', turnId: 't-cl' }, now - 4000)
      const pre = handlePreToolUse(
        st,
        {
          tool: 'call_mcp_tool',
          toolCall: {
            name: 'call_mcp_tool',
            args: {
              ServerName: 'antigravity-claude-settings_claude-local',
              ToolName: 'ask_claude',
              Arguments: {
                prompt: 'Audit timeline marker sync in Premiere',
                model: 'opus',
                mode: 'workspace-write',
              },
            },
          },
          tool_use_id: 'call-cl-1',
        },
        now - 3000,
      )

      writeFileSync(
        liveFile,
        JSON.stringify({
          updatedAt: now,
          runs: [
            {
              id: 'claude:1:' + (now - 3000),
              tool: 'ask_claude',
              model: 'Claude Opus',
              mode: 'workspace-write',
              label: 'Audit timeline marker sync',
              action: 'Writing response: checked Premiere markers',
              status: 'running',
              startedAt: now - 3000,
              updatedAt: now,
            },
          ],
        }),
      )
      pollLiveState(st, now)
      const vm = buildViewModel(st, now)
      assert.ok(vm.claudeBar)
      assert.equal(vm.claudeBar.isWorking, true)
      assert.match(vm.claudeBar.barSvg, /#D77757/)
      assert.match(vm.claudeBar.badge, /Claude Opus/)
      assert.match(vm.claudeBar.status, /checked Premiere markers/)

      const html = renderCardHtml(vm, { conversationId: '3c013280-e0ec-4ece-b242-714255d7056a' })
      assert.match(html, /class="pt-peer-card/)
      assert.match(html, /Claude Code · Audit timeline marker sync/)

      handlePostToolUse(st, pre, { text: 'All good' }, now + 500)
      const vmDone = buildViewModel(st, now + 1000)
      assert.ok(vmDone.claudeBar)
      assert.equal(vmDone.claudeBar.pct, 100)
      assert.equal(vmDone.claudeBar.isWorking, false)
    } finally {
      if (prevEnv === undefined) delete process.env.AGY_CLAUDE_LIVE_PATH
      else process.env.AGY_CLAUDE_LIVE_PATH = prevEnv
      if (prevSess === undefined) delete process.env.AGY_CLAUDE_SESSION_LIVE_PATH
      else process.env.AGY_CLAUDE_SESSION_LIVE_PATH = prevSess
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('44. v0.28.0: ignores 1-frame ffmpeg/ebur128 probes and collapses finished renders in live mode', () => {
    const now = Date.now()
    const st = createInitialState()
    handleTurnStart(st, { text: 'Check frame and export final cut', turnId: 't-ren' }, now - 5000)
    const probePre = handlePreToolUse(
      st,
      {
        tool: 'run_command',
        input: { CommandLine: 'ffmpeg -y -i in.mp4 -frames:v 1 frame.jpg', toolSummary: 'Grab 1 frame' },
        tool_use_id: 'probe-1',
      },
      now - 4000,
    )
    assert.equal(probePre.isRender, false)
    assert.equal((st.renders ?? []).length, 0)

    const eburPre = handlePreToolUse(
      st,
      {
        tool: 'run_command',
        input: { CommandLine: 'ffmpeg -i mix.wav -af ebur128 -f null -', toolSummary: 'Check loudness' },
        tool_use_id: 'probe-2',
      },
      now - 3500,
    )
    assert.equal(eburPre.isRender, false)
    assert.equal((st.renders ?? []).length, 0)

    const realPre = handlePreToolUse(
      st,
      {
        tool: 'run_command',
        input: { CommandLine: 'ffmpeg -y -i in.mp4 -c:v libx264 out.mp4', toolSummary: 'Encode final MP4' },
        tool_use_id: 'real-1',
      },
      now - 3000,
    )
    assert.equal(realPre.isRender, true)
    assert.equal((st.renders ?? []).length, 1)

    handlePostToolUse(st, realPre, { text: 'encoded' }, now - 1000)
    const vmCollapsed = buildViewModel(st, now)
    assert.equal(vmCollapsed.renders.collapsed, true)
    assert.match(vmCollapsed.renders.summaryText, /Renders · 1 completed/)
    assert.match(collectView(vmCollapsed).text, /Renders · 1 completed/)

    st.expanded = true
    const vmOpen = buildViewModel(st, now)
    assert.equal(vmOpen.renders.collapsed, false)
    assert.match(collectView(vmOpen).text, /Encode final MP4/)
  })

  test('45. v0.30.0: targetOf ignores shell variables, pollLiveState drops exited bgJobs, 2-word FR detectLang, and uiVersion 0.30.0', () => {
    assert.equal(targetOf('robocopy a $DEST_DIR/out.mp4'), '')
    assert.equal(targetOf('ffmpeg -y -i a.mov -o %TEMP%/x.mp4'), '')
    assert.equal(targetOf('ffmpeg -y -i a.mov D:/out/final.mp4'), 'D:/out/final.mp4')

    const now = Date.now()
    const st = createInitialState()
    st.bgJobs = [
      {
        id: 'bg-exit-3',
        label: 'Relancer la copie du dossier',
        kind: 'job',
        startedAt: now - 10000,
        outputPath: 'C:/fake/bg-exit.output',
      },
    ]
    pollLiveState(
      st,
      now,
      () => ({ kind: 'file', size: 42, mtimeMs: now }),
      () => 'copie…\nrobocopy error\n[exited with code 3]\n',
    )
    assert.equal(st.bgJobs.length, 0)

    assert.equal(detectLang('Oui, teste'), 'fr')

    const vm = buildViewModel(st, now)
    assert.equal(vm.uiVersion, '1.0.0')
    const html = renderCardHtml(vm, { conversationId: 'test-v030' })
    assert.match(html, /data-ui-version="1\.0\.0"/)
  })

  test('46. v0.31.0: keeps collapsed live/bg details null, renders unclipped Details pill button on inline card, and caps step notes to 2 single-line items', () => {
    const now = Date.now()
    const st = createInitialState()
    handleTurnStart(st, { text: 'Rebuild Short 2 3D set and render final video', turnId: 't-v031' }, now - 20_000)
    handleProgressTool(
      st,
      {
        title: 'Remaking Short #2 background as a real 3D Blender set with After Effects compositing',
        steps: ['Audit plates', 'Build 3D set', 'Composite in AE', 'Verify export'],
        done: 1,
        doing: 2,
      },
      now - 15_000,
    )
    for (let i = 1; i <= 10; i++) {
      handleProgressTool(
        st,
        { note: `Iteration ${i} finished cleanly. Second sentence should be stripped for readability.` },
        now - 10_000 + i * 100,
      )
    }

    // Collapsed live state keeps vm.details null while stepStrip stays populated and cardDetails stays ready
    const vmLive = buildViewModel(st, now)
    assert.equal(vmLive.details, null)
    assert.equal(vmLive.stepStrip.length, 4)
    assert.ok(vmLive.cardDetails)

    const inlineHtml = renderCardHtml(vmLive, { conversationId: 'test-v031' })
    assert.match(inlineHtml, /let detailsOpen = Boolean\(VM\.expanded \|\| VM\.reviewOpen\)/)
    assert.match(inlineHtml, /\.pt-head-row\s*\{[^}]*overflow:\s*hidden/s)
    assert.match(inlineHtml, /pt-btn-details/)
    assert.doesNotMatch(inlineHtml, /'Actions \('/)
    assert.doesNotMatch(inlineHtml, /'Hide log'/)

    // Expanded review caps notes per step to 2 single-line truncated items and omits redundant inline Outputs
    const tmp = mkdtempSync(join(tmpdir(), 'pt-v031-out-'))
    const doc = join(tmp, 'SUMMARY.md')
    writeFileSync(doc, '# Summary')
    const pw = handlePreToolUse(st, { tool: 'write_file', input: { file_path: doc } }, now - 500)
    handlePostToolUse(st, pw, { isError: false }, now - 400)
    handleTurnComplete(st, { turnId: 't-v031', reason: 'answer', answer: 'Short #2 rebuilt cleanly.', durationMs: 20_000 }, now)

    st.reviewOpen = true
    const vmReview = buildViewModel(st, now + 500)
    assert.ok(vmReview.details)
    assert.equal(vmReview.details.outputs, null)
    const activeStep = vmReview.details.steps[1]
    assert.ok(activeStep)
    assert.ok(activeStep.notes.length <= 2, `Expected <= 2 capped notes per step, got ${activeStep.notes.length}`)
    for (const noteLine of activeStep.notes) {
      assert.doesNotMatch(noteLine, /Second sentence/)
    }

    rmSync(tmp, { recursive: true, force: true })
  })

  test('47. v0.32.0: Antigravity uses its own 5-state animated mascot on all views while claudeBar keeps Claude critter', () => {
    const moods = ['run', 'tired', 'sleep', 'victory', 'ultra']
    for (const m of moods) {
      const svg = mascotSvg(m, 56, 36)
      assert.match(svg, /viewBox="0 0 28 18"/)
      assert.match(svg, /#0F172A/)
      assert.doesNotMatch(svg, /#D77757/)
      assert.match(svg, /<animate/)
      assert.match(mascotAlt(m), /^Antigravity /)
      assert.ok(mascotGlyph(m, 0).length > 0)
    }
    // Verify distinct per-mood animations & palettes
    assert.match(mascotSvg('run'), /#38BDF8/)
    assert.match(mascotSvg('sleep'), /rx="5\.8"/)
    assert.match(mascotSvg('tired'), /#7CC8FF/)
    assert.match(mascotSvg('tired'), /#E2553F/)
    assert.match(mascotSvg('victory'), /rotate/)
    assert.match(mascotSvg('ultra'), /radialGradient id="agy_ua"/)

    // Cross-agent claudeBar preserves Claude Code terracotta critter
    assert.match(claudeMascotSvg('run', 38, 25), /#D77757/)
    assert.match(claudeMascotAlt('run'), /^Claude /)

    const tmp = mkdtempSync(join(tmpdir(), 'pt-agy-mascot-'))
    const liveFile = join(tmp, 'claude-bridge-live.json')
    const prevEnv = process.env.AGY_CLAUDE_LIVE_PATH
    const prevSess = process.env.AGY_CLAUDE_SESSION_LIVE_PATH
    process.env.AGY_CLAUDE_LIVE_PATH = liveFile
    process.env.AGY_CLAUDE_SESSION_LIVE_PATH = join(tmp, 'no-session.json')
    try {
      const now = Date.now()
      writeFileSync(
        liveFile,
        JSON.stringify({
          updatedAt: now,
          runs: [
            {
              id: 'claude:1',
              tool: 'ask_claude',
              model: 'Claude Sonnet',
              label: 'Review rig',
              action: 'Checking frames',
              status: 'running',
              startedAt: now - 2000,
              updatedAt: now,
            },
          ],
        }),
      )
      const st = createInitialState()
      handleTurnStart(st, { text: 'Animate hero shot', turnId: 't-mascot' }, now - 3000)
      pollLiveState(st, now)
      const vm = buildViewModel(st, now)
      assert.doesNotMatch(vm.mascotSvg, /#D77757/)
      assert.match(vm.mascotSvg, /#818CF8/)
      assert.match(vm.mascotAlt, /^Antigravity /)
      assert.ok(vm.claudeBar)
      assert.match(vm.claudeBar.mascotSvg, /#D77757/)
      assert.match(vm.claudeBar.mascotAlt, /^Claude /)

      // Inline embed & sidecar CSS keep [mascot] [bar] [% + timeMeta] aligned on one nowrap row
      const inlineHtml = renderCardHtml(vm, { conversationId: 'test-v032-align' })
      assert.match(inlineHtml, /\.pt-bar-row\s*\{[^}]*flex-wrap:\s*nowrap/s)
      assert.match(inlineHtml, /\.pt-hero-main \.pt-bar\s*\{[^}]*flex:\s*1 1 0%/s)
      assert.match(inlineHtml, /\.pt-pct\s*\{[^}]*white-space:\s*nowrap/s)
      const stylesCss = readFileSync(new URL('../sidecars/progress_card/styles.css', import.meta.url), 'utf-8')
      assert.match(stylesCss, /\.pt-bar-wrap\s*\{[^}]*flex-wrap:\s*nowrap/s)
      assert.match(stylesCss, /\.pt-hero-main \.pt-bar\s*\{[^}]*flex:\s*1 1 0%/s)
    } finally {
      if (prevEnv === undefined) delete process.env.AGY_CLAUDE_LIVE_PATH
      else process.env.AGY_CLAUDE_LIVE_PATH = prevEnv
      if (prevSess === undefined) delete process.env.AGY_CLAUDE_SESSION_LIVE_PATH
      else process.env.AGY_CLAUDE_SESSION_LIVE_PATH = prevSess
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('47. v0.33.0: merges claude-session-live.json with exact pct and renders agyDelegations with Monitor buttons', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-v033-dual-'))
    const sessFile = join(tmp, 'claude-session-live.json')
    const gemFile = join(tmp, 'antigravity-live.json')
    const ideFile = join(tmp, 'antigravity-ide-live.json')
    const prevSess = process.env.AGY_CLAUDE_SESSION_LIVE_PATH
    const prevGem = process.env.AGY_GEMINI_LIVE_PATH
    process.env.AGY_CLAUDE_SESSION_LIVE_PATH = sessFile
    process.env.AGY_GEMINI_LIVE_PATH = gemFile
    try {
      const now = Date.now()
      const st = createInitialState()
      writeFileSync(
        sessFile,
        JSON.stringify({
          updatedAt: now,
          runs: [
            {
              id: 'claude-sess-1',
              tool: 'claude-code',
              source: 'session',
              model: 'Claude Opus 5.5',
              label: 'Refining Short #2 Blender lighting',
              action: 'step 2/4: Adjusting rim keyframe',
              status: 'running',
              pct: 64,
              stepsText: '2/4',
              startedAt: now - 8000,
              updatedAt: now,
            },
          ],
        }),
      )
      writeFileSync(
        gemFile,
        JSON.stringify({
          updatedAt: now,
          runs: [
            {
              id: 'gem-1',
              tool: 'gemini_digest',
              model: 'gemini-4-carbon-medium',
              mode: 'read-only',
              label: 'Audit scene assets',
              action: 'Reading 14 textures',
              status: 'running',
              steps: 4,
              convId: 'abc12345-0000-1111-2222-333344445555',
              monitorPath: 'C:/fake/brain/abc12345/MONITOR.md',
              startedAt: now - 5000,
              updatedAt: now,
            },
          ],
        }),
      )
      pollLiveState(st, now)
      const vm = buildViewModel(st, now)
      assert.ok(vm.claudeBar)
      assert.equal(vm.claudeBar.pct, 64)
      assert.equal(vm.claudeBar.pctText, '64%')
      assert.match(vm.claudeBar.badge, /2\/4/)
      assert.equal(vm.agyDelegations.length, 1)
      assert.match(vm.agyDelegations[0].title, /Gemini Delegation · Audit scene assets/)
      assert.match(vm.agyDelegations[0].badge, /Carbon medium/)

      const inlineHtml = renderCardHtml(vm, { conversationId: 'test-v033-inline' })
      assert.match(inlineHtml, /pt-peer-card is-agy/)
      assert.match(inlineHtml, />Monitor</)
      assert.match(inlineHtml, />Chat ID</)
      assert.match(inlineHtml, /data\.viewModel\.claudeBar, data\.viewModel\.agyDelegations/)

      // Also verify IDE live publisher writes valid running state
      handleTurnStart(st, { text: 'Build dual progress UI', turnId: 't-ide' }, now - 3000)
      handleProgressTool(st, { title: 'Dual Tracker', steps: ['Spec', 'Code'], doing: 2 }, now - 1000)
      publishAntigravityIdeLive(st, { conversationId: 'conv-ide-1234', now, livePath: ideFile })
      const ideParsed = JSON.parse(readFileSync(ideFile, 'utf-8'))
      assert.equal(ideParsed.runs.length, 1)
      assert.equal(ideParsed.runs[0].convId, 'conv-ide-1234')
      assert.equal(ideParsed.runs[0].status, 'running')
      assert.equal(ideParsed.runs[0].stepsText, '1/2')
    } finally {
      if (prevSess === undefined) delete process.env.AGY_CLAUDE_SESSION_LIVE_PATH
      else process.env.AGY_CLAUDE_SESSION_LIVE_PATH = prevSess
      if (prevGem === undefined) delete process.env.AGY_GEMINI_LIVE_PATH
      else process.env.AGY_GEMINI_LIVE_PATH = prevGem
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('49. external Claude session runs persist across resetRequestState and handleTurnComplete without flickering', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-agy-no-flicker-'))
    const sessFile = join(tmp, 'claude-session-live.json')
    const prevSess = process.env.AGY_CLAUDE_SESSION_LIVE_PATH
    process.env.AGY_CLAUDE_SESSION_LIVE_PATH = sessFile
    try {
      const now = Date.now()
      writeFileSync(
        sessFile,
        JSON.stringify({
          updatedAt: now,
          runs: [
            {
              id: 'claude-sess-steady',
              source: 'session',
              tool: 'claude-code',
              model: 'Claude Opus',
              label: 'Steady Claude session',
              action: 'Running verification',
              status: 'running',
              pct: 45,
              startedAt: now - 4000,
              updatedAt: now,
            },
          ],
        }),
      )
      const st = createInitialState()
      pollLiveState(st, now)
      assert.equal(st.claudeRuns.length, 1)
      assert.equal(st.claudeRuns[0].status, 'running')

      // Simulate Antigravity starting a new turn/request and completing a turn without session file mtime changing
      handleTurnStart(st, { text: 'New Antigravity turn', turnId: 't-steady-1' }, now + 100)
      pollLiveState(st, now + 150)
      assert.equal(st.claudeRuns.length, 1)
      assert.equal(st.claudeRuns[0].status, 'running')

      handleTurnComplete(st, { turnId: 't-steady-1', reason: 'answer', answer: 'Done.' }, now + 500)
      pollLiveState(st, now + 600)
      const vm = buildViewModel(st, now + 600)
      assert.ok(vm.claudeBar)
      assert.equal(vm.claudeBar.isWorking, true)
      assert.equal(vm.claudeBar.pct, 45)
    } finally {
      if (prevSess === undefined) delete process.env.AGY_CLAUDE_SESSION_LIVE_PATH
      else process.env.AGY_CLAUDE_SESSION_LIVE_PATH = prevSess
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('50. detects nested subagent trees (/teamwork) and send_message wakeups as active background AI work instead of 100% done', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-nested-subagents-'))
    try {
      const parentId = '9e370ef7-1787-4928-b0eb-2e13c31d2651'
      const coordId = 'b6521f10-b3a1-4d31-88df-c0ead20723e4'
      const interId = '3604cd5a-5741-404b-be05-0aa47c1064c6'
      const now = Date.now()
      const iso = offsetMs => new Date(now + offsetMs).toISOString()

      const mkConv = id => {
        mkdirSync(join(tmp, 'brain', id, '.system_generated', 'logs'), { recursive: true })
        mkdirSync(join(tmp, 'brain', id, '.system_generated', 'subagents'), { recursive: true })
      }
      mkConv(parentId)
      mkConv(coordId)
      mkConv(interId)

      // Parent spawned Coordinator, Coordinator spawned Interviewer (grandchild)
      writeFileSync(
        join(tmp, 'brain', parentId, '.system_generated', 'subagents', `${coordId}.json`),
        JSON.stringify({
          conversationId: coordId,
          subagentDescriptor: { typeName: 'teamwork', role: 'Teamwork Coordinator' },
          state: 'SUBAGENT_STATE_ALIVE',
          spawnStepIndex: 2,
        }),
        'utf-8',
      )
      writeFileSync(
        join(tmp, 'brain', coordId, '.system_generated', 'subagents', `${interId}.json`),
        JSON.stringify({
          conversationId: interId,
          subagentDescriptor: { typeName: 'teamwork_interviewer', role: 'Task Interviewer' },
          state: 'SUBAGENT_STATE_ALIVE',
          spawnStepIndex: 5,
        }),
        'utf-8',
      )

      // Parent chat ended its reply and entered "Waiting for subagent"
      const parentLines = [
        JSON.stringify({
          step_index: 0,
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: iso(-30_000),
          content: '<USER_REQUEST>Check le repo et continue en utilisant /teamwork</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: iso(-29_000),
          content: 'Je lance /teamwork.',
          tool_calls: [{ name: 'invoke_subagent', args: { Role: '"Teamwork Coordinator"', TypeName: '"teamwork"' } }],
        }),
        JSON.stringify({
          step_index: 2,
          type: 'GENERIC',
          status: 'DONE',
          created_at: iso(-28_000),
          content: `Created the following subagent:\n{\n  "conversationId": "${coordId}"\n}`,
        }),
        JSON.stringify({
          step_index: 3,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: iso(-20_000),
          content: 'Ton lancement /teamwork est en préparation.',
          tool_calls: [],
        }),
      ]
      writeFileSync(join(tmp, 'brain', parentId, '.system_generated', 'logs', 'transcript.jsonl'), parentLines.join('\n') + '\n', 'utf-8')

      // Coordinator finished its turn after launching grandchild Interviewer
      const coordLines = [
        JSON.stringify({
          step_index: 0,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: iso(-25_000),
          content: 'Lancement de teamwork_interviewer.',
          tool_calls: [{ name: 'invoke_subagent', args: { Role: '"Task Interviewer"' } }],
        }),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: iso(-18_000),
          content: 'Entretien lancé auprès de teamwork_interviewer.',
          tool_calls: [],
        }),
      ]
      writeFileSync(join(tmp, 'brain', coordId, '.system_generated', 'logs', 'transcript.jsonl'), coordLines.join('\n') + '\n', 'utf-8')

      // Grandchild Interviewer is actively running tools right now!
      const interLines = [
        JSON.stringify({
          step_index: 0,
          type: 'SYSTEM_MESSAGE',
          status: 'DONE',
          created_at: iso(-17_000),
          content: 'Analyze Cormus repo and prepare interview.',
        }),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: iso(-8_000),
          content: 'Reading README.',
          tool_calls: [{ name: 'read_file', args: { Path: '"/Users/remy/Projects/Cormus/README.md"' } }],
        }),
        JSON.stringify({
          step_index: 2,
          type: 'GENERIC',
          status: 'DONE',
          created_at: iso(-5_000),
          content: '# Cormus README',
        }),
      ]
      writeFileSync(join(tmp, 'brain', interId, '.system_generated', 'logs', 'transcript.jsonl'), interLines.join('\n') + '\n', 'utf-8')

      // 1) While grandchild is working, parent MUST be in Background Work mode (NOT 100% review/done!)
      const st = createInitialState()
      syncFromAntigravity(st, { appDataDir: tmp, conversationId: parentId, serverBootAt: now - 300_000 })
      const vmBg = buildViewModel(st, now)
      assert.equal(vmBg.mode, 'background', 'Must stay in background mode while grandchild subagent is actively working')
      assert.match(vmBg.head, /Task Interviewer/, 'Background header must surface active grandchild role')
      assert.ok(vmBg.lines.some(l => /Task Interviewer/.test(l)), 'Background lines must list active grandchild')

      // 2) Once grandchild finishes with a final reply (no tool_calls), card transitions cleanly to review (100%)
      writeFileSync(
        join(tmp, 'brain', interId, '.system_generated', 'logs', 'transcript.jsonl'),
        [
          ...interLines,
          JSON.stringify({
            step_index: 3,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: iso(-2_000),
            content: 'Message envoyé à l agent relais.',
            tool_calls: [],
          }),
        ].join('\n') + '\n',
        'utf-8',
      )
      syncFromAntigravity(st, { appDataDir: tmp, conversationId: parentId, serverBootAt: now - 300_000 })
      const vmDone = buildViewModel(st, now)
      assert.equal(vmDone.mode, 'review', 'Once all subagents finish, card must transition cleanly to review mode')

      // 3) Follow-up turn wakes persistent subagent via send_message -> immediately enters background mode
      const turn2Lines = [
        ...parentLines,
        JSON.stringify({
          step_index: 4,
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: iso(-1_500),
          content: '<USER_REQUEST>Voici mes réponses, on continue</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 5,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: iso(-1_000),
          content: 'Je transmets tes réponses.',
          tool_calls: [{ name: 'send_message', args: { Recipient: `"${interId}"`, Message: '"Réponses utilisateur"' } }],
        }),
        JSON.stringify({
          step_index: 6,
          type: 'GENERIC',
          status: 'DONE',
          created_at: iso(-900),
          content: `Message sent to "${interId}"`,
        }),
        JSON.stringify({
          step_index: 7,
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: iso(-800),
          content: 'Réponses transmises, j attends le retour.',
          tool_calls: [],
        }),
      ]
      writeFileSync(join(tmp, 'brain', parentId, '.system_generated', 'logs', 'transcript.jsonl'), turn2Lines.join('\n') + '\n', 'utf-8')
      syncFromAntigravity(st, { appDataDir: tmp, conversationId: parentId, serverBootAt: now - 300_000 })
      const vmWake = buildViewModel(st, now)
      assert.equal(vmWake.mode, 'background', 'send_message wakeup to an earlier-turn subagent must immediately show background mode')
      assert.match(vmWake.head, /Task Interviewer/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('51. surfaces Antigravity slash commands, loaded SKILL.md skills, and nested subagents with clickable logs in background & review modes', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-skills-subagents-'))
    try {
      const parentId = '11111111-2222-3333-4444-555555555555'
      const coordId = '22222222-2222-3333-4444-555555555555'
      const expId = '33333333-2222-3333-4444-555555555555'
      const now = Date.now()
      const iso = offsetMs => new Date(now + offsetMs).toISOString()

      for (const id of [parentId, coordId, expId]) {
        mkdirSync(join(tmp, 'brain', id, '.system_generated', 'logs'), { recursive: true })
        mkdirSync(join(tmp, 'brain', id, '.system_generated', 'subagents'), { recursive: true })
      }
      writeFileSync(
        join(tmp, 'brain', parentId, '.system_generated', 'subagents', `${coordId}.json`),
        JSON.stringify({
          conversationId: coordId,
          subagentDescriptor: { typeName: 'teamwork', role: 'Teamwork Coordinator' },
          state: 'SUBAGENT_STATE_ALIVE',
        }),
        'utf-8',
      )
      writeFileSync(
        join(tmp, 'brain', coordId, '.system_generated', 'subagents', `${expId}.json`),
        JSON.stringify({
          conversationId: expId,
          subagentDescriptor: { typeName: 'teamwork_explorer', role: 'Explorer Rust Core' },
          state: 'SUBAGENT_STATE_ALIVE',
        }),
        'utf-8',
      )
      writeFileSync(
        join(tmp, 'brain', parentId, '.system_generated', 'logs', 'transcript.jsonl'),
        [
          JSON.stringify({
            step_index: 0,
            type: 'USER_INPUT',
            status: 'DONE',
            created_at: iso(-20_000),
            content: '<USER_REQUEST>Analyse le repo avec /teamwork et /grill-me</USER_REQUEST>',
          }),
          JSON.stringify({
            step_index: 1,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: iso(-19_000),
            content: 'Je charge le skill et je lance teamwork.',
            tool_calls: [
              { name: 'read_file', args: { Path: '"/Users/remy/.gemini/config/plugins/remy-claude-mirror/skills/remy-prompt-workflow/SKILL.md"' } },
            ],
          }),
          JSON.stringify({
            step_index: 2,
            type: 'GENERIC',
            status: 'DONE',
            created_at: iso(-18_000),
            content: '# skill',
          }),
          JSON.stringify({
            step_index: 3,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: iso(-15_000),
            content: 'Équipe lancée.',
            tool_calls: [],
          }),
        ].join('\n') + '\n',
        'utf-8',
      )
      writeFileSync(
        join(tmp, 'brain', coordId, '.system_generated', 'logs', 'transcript.jsonl'),
        [
          JSON.stringify({
            step_index: 0,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: iso(-14_000),
            content: 'Coord ready.',
            tool_calls: [],
          }),
        ].join('\n') + '\n',
        'utf-8',
      )
      writeFileSync(
        join(tmp, 'brain', expId, '.system_generated', 'logs', 'transcript.jsonl'),
        [
          JSON.stringify({
            step_index: 0,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: iso(-6_000),
            content: 'Reading Cargo.toml',
            tool_calls: [
              { name: 'read_file', args: { Path: '"/Users/remy/Projects/Cormus/Cargo.toml"' } },
              { name: 'read_file', args: { Path: '"/Users/remy/.gemini/antigravity/builtin/skills/run-workflow/SKILL.md"' } },
            ],
          }),
        ].join('\n') + '\n',
        'utf-8',
      )

      const st = createInitialState()
      syncFromAntigravity(st, { appDataDir: tmp, conversationId: parentId, serverBootAt: now - 300_000 })
      st.focus = expId
      const vm = buildViewModel(st, now)
      assert.equal(vm.mode, 'background')
      const skillLabels = (vm.skills || []).map(s => s.label)
      assert.ok(skillLabels.includes('/teamwork'), 'Must surface /teamwork command pill')
      assert.ok(skillLabels.includes('/grill-me'), 'Must surface /grill-me command pill')
      assert.ok(skillLabels.includes('remy-prompt-workflow'), 'Must surface main loaded SKILL.md')
      assert.ok(skillLabels.includes('run-workflow'), 'Must surface subagent loaded SKILL.md')
      assert.ok(vm.helpers && vm.helpers.items.length === 2, 'Background mode must expose helpers list')
      const expItem = vm.helpers.items.find(i => i.id === expId)
      assert.equal(expItem.depth, 2)
      assert.equal(expItem.typeBadge, 'explorer')
      assert.ok(vm.helpers.selected && vm.helpers.selected.entries.length >= 1, 'Clicking a subagent must show its real recent actions')

      const html = renderCardHtml(vm, { sidecarUrl: 'http://127.0.0.1:1234', conversationId: parentId })
      assert.match(html, /pt-skills-strip/)
      assert.match(html, /Explorer Rust Core/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('52. Mission Control v1.0: extracts model/context/cache telemetry, segmented steps, activityFeed, and publishes background subagents to IDE live bridge', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pt-mission-control-'))
    const ideLivePath = join(tmp, 'antigravity-ide-live.json')
    try {
      const convId = '44444444-2222-3333-4444-555555555555'
      const subId = '55555555-2222-3333-4444-555555555555'
      const now = Date.now()
      const iso = offsetMs => new Date(now + offsetMs).toISOString()

      for (const id of [convId, subId]) {
        mkdirSync(join(tmp, 'brain', id, '.system_generated', 'logs'), { recursive: true })
        mkdirSync(join(tmp, 'brain', id, '.system_generated', 'subagents'), { recursive: true })
      }
      writeFileSync(
        join(tmp, 'brain', convId, '.system_generated', 'subagents', `${subId}.json`),
        JSON.stringify({
          conversationId: subId,
          subagentDescriptor: { typeName: 'teamwork_explorer', role: 'Explorer Core' },
          state: 'SUBAGENT_STATE_ALIVE',
        }),
        'utf-8',
      )
      writeFileSync(
        join(tmp, 'brain', convId, '.system_generated', 'logs', 'transcript.jsonl'),
        [
          JSON.stringify({
            step_index: 0,
            type: 'USER_INPUT',
            status: 'DONE',
            created_at: iso(-15_000),
            content: '<USER_REQUEST>Améliore avec /teamwork</USER_REQUEST>',
          }),
          JSON.stringify({
            step_index: 1,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: iso(-12_000),
            model: 'gemini-4-neon-high',
            input_tokens: 4000,
            cache_read_tokens: 44000,
            output_tokens: 800,
            content: 'Je lance le plan.',
            tool_calls: [
              {
                name: 'call_mcp_tool',
                args: {
                  ServerName: '"progress-tracker_progress-tracker"',
                  ToolName: '"progress"',
                  Arguments: JSON.stringify({ conversationId: convId, title: 'Mission Control', steps: ['Analyser', 'Construire', 'Tester'], doing: 2 }),
                },
              },
            ],
          }),
          JSON.stringify({
            step_index: 2,
            type: 'GENERIC',
            status: 'DONE',
            created_at: iso(-11_000),
            content: 'Progress updated.',
          }),
          JSON.stringify({
            step_index: 3,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: iso(-9_000),
            model: 'gemini-4-neon-high',
            input_tokens: 4000,
            cache_read_tokens: 44000,
            output_tokens: 300,
            content: 'En attente de Explorer Core.',
            tool_calls: [],
          }),
        ].join('\n') + '\n',
        'utf-8',
      )
      writeFileSync(
        join(tmp, 'brain', subId, '.system_generated', 'logs', 'transcript.jsonl'),
        [
          JSON.stringify({
            step_index: 0,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: iso(-4_000),
            content: 'Checking code',
            tool_calls: [{ name: 'read_file', args: { Path: '"/Users/remy/Projects/Cormus/README.md"' } }],
          }),
        ].join('\n') + '\n',
        'utf-8',
      )

      const st = createInitialState()
      syncFromAntigravity(st, { appDataDir: tmp, conversationId: convId, serverBootAt: now - 300_000 })
      const vm = buildViewModel(st, now)
      assert.equal(vm.mode, 'background')
      assert.equal(vm.telemetry.model, 'Neon High')
      assert.equal(vm.telemetry.contextText, '48k ctx')
      assert.equal(vm.telemetry.cacheText, '92% cache')
      assert.ok(vm.stepSegments && vm.stepSegments.total === 3)
      assert.ok(Array.isArray(vm.activityFeed) && vm.activityFeed.length >= 1)

      publishAntigravityIdeLive(st, { appDataDir: tmp, conversationId: convId, now, livePath: ideLivePath })
      const liveData = JSON.parse(readFileSync(ideLivePath, 'utf-8'))
      assert.equal(liveData.runs.length, 1)
      assert.equal(liveData.runs[0].status, 'running')
      assert.equal(liveData.runs[0].model, 'Neon High')
      assert.equal(liveData.runs[0].subagentsWorking, 1)
      assert.ok(liveData.runs[0].skills.includes('/teamwork'))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
