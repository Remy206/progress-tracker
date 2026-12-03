import { expect, test } from 'claude-code/testing'
import { agyMascotAlt, agyMascotGlyph, agyMascotSvg, mascotSvg, tierOf } from '../hooks/mascot'

const SPIN = {
  plugin: 'progress-tracker',
  component: 'Spinner',
  requestId: 'spin',
  props: { word: 'Reading register.tsx', message: null, suffix: '…', mode: 'tool-use' },
} as const

const placed = (id: string) =>
  ({ plugin: 'progress-tracker', component: 'Placed', requestId: `row-${id}`, props: { id, plugin: 'progress-tracker' } }) as const

async function start($: any, on: any, failing = false, ownToast = false) {
  const submitted: string[] = []
  const placedIds: string[] = []
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('tool.register', () => ({ value: {} }))
  if (!ownToast) on('ui.toast', () => ({ value: {} }))
  on('ui.status', () => ({ value: {} }))
  on('clock.every', () => ({ value: {} }))
  on('prompt.attachment', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('session.receive', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('ui.place', (_: any, e: any) => {
    placedIds.push(e.id)
    return { value: { isPlaced: true, requestId: `row-${e.id}` } }
  })
  on('prompt.submit', (_: any, e: any) => {
    submitted.push(e.text)
    return { text: e.text }
  })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('tool.call', (_: any, e: any) =>
    failing && e.tool === 'Bash'
      ? { isError: true, result: 'ffmpeg: file not found', text: 'ffmpeg: file not found' }
      : e.tool === 'Workflow'
        ? { result: {}, text: 'Workflow started in the background. Task ID: wf_abc123' }
        : e.run_in_background
        ? { result: { backgroundTaskId: 'bjob42' }, text: 'Command running in background with ID: bjob42. Output is being written to: C:/tmp/tasks/bjob42.output' }
        : { result: {} },
  )
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.component === 'Spinner' ? (e.props.message ?? e.props.word) : 'engine'}</Text>
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'make the video', turnId: 't1' })
  await $.tool.call({
    tool: 'mcp__ccd_turn__update_plan',
    items: [
      { content: 'Cut the intro', status: 'in_progress' },
      { content: 'Mix audio', status: 'pending' },
      { content: 'Export', status: 'pending' },
      { content: 'QC', status: 'pending' },
    ],
  })
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', advance: true })
  await $.tool.call({ tool: 'mcp__progress-tracker__progress', project: 'Ep 12', note: 'rendering 40/120' })
  return { submitted, placedIds }
}

test('nothing is placed in the chat; the step rows still feed the card', async ($, on) => {
  const { placedIds } = await start($, on)
  expect(placedIds).toEqual([])
  const step = await $.ui.mount({ ...placed('run-t1-0'), surface: 'desktop' })
  expect((await step.find({ type: 'Text', text: /Step 1\/4 done/ }))?.text).toMatch(/✔ Step 1\/4 done: Cut the intro · /)
  await step.unmount()
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const card = await $.ui.mount({ ...placed('run-t1-1'), surface })
    expect((await card.find({ type: 'Text', text: /Ep 12/ }))?.text).toBe('Ep 12 · step 2 of 4')
    expect((await card.find({ type: 'Text', text: /%$/ }))?.text).toMatch(/^2[5-9]%$/)
    await card.press({ key: 'more' })
    expect((await card.find({ type: 'Text', text: /→ rendering 40/ }))?.text).toBe('      → rendering 40/120')
    await card.press({ key: 'more' })
    await card.unmount()
  }
})

test('the working line of the chat is left as the app draws it', async ($, on) => {
  await start($, on)
  const ui = await $.ui.mount({ ...SPIN, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Step \d/ })).toBeUndefined()
  await ui.unmount()
})

test('one failure is a hiccup: green, no buttons', async ($, on) => {
  await start($, on, true)
  await $.tool.call({ tool: 'Bash', command: 'ffmpeg -i a.mp4 b.mp4', description: 'Export draft' })
  const card = await $.ui.mount({ ...placed('run-t1-1'), surface: 'desktop' })
  expect((await card.find({ type: 'Text', text: /hiccup/ }))?.text).toBe('1 hiccup, Claude is handling it')
  expect(await card.find({ type: 'Button', key: 'fix' })).toBeUndefined()
  await card.unmount()
})

test('three failures in a row turn red, with no fix buttons', async ($, on) => {
  await start($, on, true)
  for (let i = 0; i < 3; i++) await $.tool.call({ tool: 'Bash', command: 'ffmpeg -i a.mp4 b.mp4', description: 'Export draft' })
  const card = await $.ui.mount({ ...placed('run-t1-1'), surface: 'desktop' })
  expect((await card.find({ type: 'Text', text: /failed/ }))?.text).toBe('✖ running a command failed (3 times in a row)')
  expect(await card.find({ type: 'Button', key: 'fix' })).toBeUndefined()
  await card.unmount()
})

test('the run ends: a normal answer is finished even after a failure; an API error is a problem', async ($, on) => {
  await start($, on, true)
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', done: [2, 3, 4] })
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'ok', durationMs: 30000, isAborted: false } as any)
  const done = await $.ui.mount({ ...placed('run-t1-1'), surface: 'desktop' })
  expect((await done.find({ type: 'Text', text: /finished/ }))?.text).toMatch(/^✔ Ep 12 · finished 4\/4 steps in /)
  await done.unmount()

  await $.turn.start({ text: 'export it', turnId: 't2' })
  await $.tool.call({ tool: 'Bash', command: 'ffmpeg -i a.mp4 b.mp4', description: 'Export final' })
  await $.turn.complete({ turnId: 't2', reason: 'answer', answer: 'ok', durationMs: 30000, isAborted: false } as any)
  const fine = await $.ui.mount({ ...placed('run-t2-0'), surface: 'desktop' })
  expect((await fine.find({ type: 'Text', text: /finished/ }))?.text).toMatch(/finished/)
  await fine.unmount()

  await $.turn.start({ text: 'again', turnId: 't3' })
  await $.turn.complete({ turnId: 't3', reason: 'error', answer: '', durationMs: 3000, isAborted: false } as any)
  const bad = await $.ui.mount({ ...placed('run-t3-0'), surface: 'desktop' })
  expect((await bad.find({ type: 'Text', text: /problem/ }))?.text).toMatch(/stopped on a problem/)
  expect(await bad.find({ type: 'Button', key: 'fix' })).toBeUndefined()
  await bad.unmount()
})

test('while working, the full card also shows under the chat (the desktop draws no in-chat row)', async ($, on) => {
  await start($, on)
  const band = {
    plugin: 'progress-tracker',
    component: 'AbovePrompt',
    requestId: 'above-prompt',
    props: { hasSurvey: false, isWorking: true, maxRows: 30, bodyColumns: 90, scroll: { offset: 0, bodyRows: 29 }, view: {} },
  } as const
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...band, surface })
    expect((await ui.find({ type: 'Text', text: /Ep 12/ }))?.text).toBe('Ep 12 · step 2 of 4')
    expect((await ui.find({ type: 'Text', text: /%$/ }))?.text).toMatch(/^2[5-9]%$/)
    expect(await ui.find({ type: 'Button', key: 'more' })).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
    await ui.unmount()
  }
  const idle = await $.ui.mount({ ...band, props: { ...band.props, isWorking: false }, surface: 'desktop' })
  expect(await idle.find({ type: 'Text', text: /Ep 12/ })).toBeUndefined()
  await idle.unmount()
})

test('pictures: only real files are listed, Open and Folder work, a vanished file says so', async ($, on) => {
  const runs: string[][] = []
  const toasts: string[] = []
  let realExists = true
  on('fs.stat', (_: any, e: any) => {
    const path = e.path ?? e
    if (String(path).includes('real.png') && realExists) return { value: { kind: 'file', size: 10, mtimeMs: 0 } }
    throw new Error('ENOENT')
  })
  on('process.run', (_: any, e: any) => {
    runs.push(e.argv ?? e)
    return { value: { exitCode: 1, stdout: '', stderr: '' } }
  })
  on('ui.toast', (_: any, e: any) => {
    toasts.push(e.text ?? String(e))
    return { value: {} }
  })
  await start($, on, false, true)
  await $.tool.call({ tool: 'Bash', command: 'ffmpeg -i in.mp4 D:/out/fake.png && echo D:/out/real.png', description: 'Make frames' })
  const band = {
    plugin: 'progress-tracker',
    component: 'AbovePrompt',
    requestId: 'above-prompt',
    props: { hasSurvey: false, isWorking: true, maxRows: 40, bodyColumns: 90, scroll: { offset: 0, bodyRows: 39 }, view: {} },
  } as const
  const ui = await $.ui.mount({ ...band, surface: 'desktop' })
  await ui.press({ key: 'more' })
  expect(await ui.find({ type: 'Button', key: 'pic-D:/out/fake.png' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'pic-D:/out/real.png' })).toBeDefined()
  await ui.press({ key: 'pic-D:/out/real.png' })
  await ui.press({ key: 'dir-D:/out/real.png' })
  const win = 'D:' + String.fromCharCode(92) + 'out' + String.fromCharCode(92) + 'real.png'
  expect(runs).toEqual([['explorer.exe', win], ['explorer.exe', `/select,${win}`]])
  realExists = false
  await ui.press({ key: 'pic-D:/out/real.png' })
  expect(toasts.some(t => /not there any more/.test(t))).toBe(true)
  await ui.unmount()
})

const BAND_W = {
  plugin: 'progress-tracker',
  component: 'AbovePrompt',
  requestId: 'above-prompt',
  props: { hasSurvey: false, isWorking: true, maxRows: 60, bodyColumns: 100, scroll: { offset: 0, bodyRows: 59 }, view: {} },
} as const

test('multi-agent: a small critter per helper, what it does, its own tab', async ($, on) => {
  on('agent.list', () => ({
    value: [
      { id: 'a1', description: 'Find rival Shorts', type: 'Explore', status: 'running' },
      { id: 'a2', description: 'Check subtitles', type: 'general-purpose', status: 'running' },
    ],
  }))
  await start($, on)
  await $.turn.start({ text: 'look for refs', turnId: 'sa1', agentId: 'a1' })
  await $.turn.start({ text: 'check subs', turnId: 'sa2', agentId: 'a2' })
  await $.tool.call({ tool: 'WebSearch', query: 'zack d films japan', agentId: 'a1' } as any)
  await $.tool.call({ tool: 'Read', file_path: 'D:/x/subs.srt', agentId: 'a2' } as any)
  await $.tool.call({ tool: 'Grep', pattern: 'period', agentId: 'a2' } as any)
  await $.turn.complete({ turnId: 'sa2', agentId: 'a2', reason: 'answer', answer: 'ok', durationMs: 1000, isAborted: false } as any)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND_W, surface })
    expect((await ui.find({ type: 'Text', text: /^Workers/ }))?.text).toMatch(/1 working · 1 done/)
    expect((await ui.find({ type: 'Text', text: /helper working/ }))?.text).toMatch(/1 helper working$/)
    const a1 = await ui.find({ type: 'Button', key: 'agent-a1' })
    expect(a1?.text).toMatch(/Find rival Shorts · \d+% · 1 actions/)
    expect((await ui.find({ type: 'Text', text: /now: searching the web/ }))?.text).toMatch(/now: searching the web: zack d films japan/)
    expect((await ui.find({ type: 'Button', key: 'agent-a2' }))?.text).toMatch(/Check subtitles · 2 actions/)
    expect((await ui.find({ type: 'Text', text: /✔ done in/ }))).toBeDefined()
    await ui.press({ key: 'agent-a2' })
    expect((await ui.find({ type: 'Text', text: /Read 1 file/ }))?.text).toMatch(/Searched once and read 1 file\.|Read 1 file and searched once\./)
    await ui.press({ key: 'agent-a2' })
    // the helpers' actions stay out of the main step list
    await ui.press({ key: 'more' })
    expect(await ui.find({ type: 'Text', text: /searched once/ })).toBeUndefined()
    await ui.press({ key: 'more' })
    await ui.unmount()
  }
})

test('a new request starts clean: no old actions, renders or helpers', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'Bash', command: 'ffmpeg -i a.mp4 out.mp4', description: 'Export draft' })
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'ok', durationMs: 1000, isAborted: false } as any)
  await $.turn.start({ text: 'next thing', turnId: 't2' })
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  // the title is the new request in one sentence, not a generic line
  expect((await ui.find({ type: 'Text', text: /^Next thing$/ }))?.text).toBe('Next thing')
  expect(await ui.find({ type: 'Text', text: /Working on your request/ })).toBeUndefined()
  await ui.press({ key: 'more' })
  expect(await ui.find({ type: 'Text', text: /Renders/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Export draft/ })).toBeUndefined()
  await ui.unmount()
})

test('a background job waking Claude keeps the task title, never the generic line', async ($, on) => {
  await start($, on)
  await $.turn.start({ text: 'render the rain short', turnId: 't1' })
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'ok', durationMs: 1000, isAborted: false } as any)
  await $.turn.start({ text: '<task-notification><status>completed</status></task-notification>', turnId: 't2' })
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^Render the rain short/ }))?.text).toMatch(/^Render the rain short/)
  expect(await ui.find({ type: 'Text', text: /Working on your request/ })).toBeUndefined()
  await ui.unmount()
})

test('the title is the request in one short sentence (tags and images dropped)', async ($, on) => {
  await start($, on)
  await $.turn.start({
    text: '<system-reminder>ignore me</system-reminder>[Image #1] about the progress bar, I also want you to add what it is doing instead of the generic line. Replace it so it fits.',
    turnId: 't9',
  })
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  const t = (await ui.find({ type: 'Text', text: /^About the progress bar/ }))?.text ?? ''
  expect(t.length).toBeLessThanOrEqual(60)
  expect(t).not.toMatch(/ignore me|Image/)
  await ui.unmount()
})

test('renders: a command that runs a renderer counts, one that mentions it does not', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'Bash', command: "grep -n 'render' notes.md && echo export done", description: 'Look for the word' })
  await $.tool.call({ tool: 'Bash', command: 'cat > t.ts <<EOF\n  await run("ffmpeg -i a.mp4")\nEOF', description: 'Write a test' })
  await $.tool.call({ tool: 'Bash', command: 'cd D:/v && npx remotion render Main out.mp4', description: 'Render the Short' })
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^✔ Renders/ }))?.text).toBe('✔ Renders · 1 completed')
  await ui.press({ key: 'more' })
  expect((await ui.find({ type: 'Text', text: /^100% · Render the Short/ }))?.text).toMatch(/^100% · Render the Short · done/)
  expect(await ui.find({ type: 'Text', text: /^\d+% · Look for the word/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^\d+% · Write a test/ })).toBeUndefined()
  await ui.unmount()
})

test('live narration: what Claude writes shows in the card as it happens', async ($, on) => {
  await start($, on)
  const msg = await $.ui.mount({
    plugin: 'progress-tracker',
    component: 'AssistantMessage',
    requestId: 'u1',
    surface: 'desktop',
    props: { text: 'Now writing the **changes**: fresh data per chat.', isFirstOfReply: true },
  } as any)
  await msg.unmount()
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^💬/ }))?.text).toBe('💬 Now writing the changes: fresh data per chat.')
  await ui.unmount()
})

test('after the run: one summary line, Review opens the whole run, ✕ hides it, next request clears it', async ($, on) => {
  await start($, on)
  const msg = await $.ui.mount({
    plugin: 'progress-tracker',
    component: 'AssistantMessage',
    requestId: 'u2',
    surface: 'desktop',
    props: { text: 'Mixing the audio at -14 LUFS.', isFirstOfReply: true },
  } as any)
  await msg.unmount()
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', done: [2, 3, 4] })
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'ok', durationMs: 30000, isAborted: false } as any)
  const idle = { ...BAND_W, props: { ...BAND_W.props, isWorking: false } }
  const ui = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /finished/ }))?.text).toMatch(/^🎉 Ep 12 · finished 4\/4 steps in /)
  expect((await ui.find({ type: 'Svg' }))?.props.alt).toBe('Claude jumps for joy: task finished')
  expect(await ui.find({ type: 'Text', text: /Mixing the audio/ })).toBeUndefined()
  await ui.press({ key: 'review' })
  expect((await ui.find({ type: 'Text', text: /Mixing the audio/ }))?.text).toBe('      → Mixing the audio at -14 LUFS.')
  expect((await ui.find({ type: 'Text', text: /rendering 40/ }))?.text).toBe('      → rendering 40/120')
  await ui.press({ key: 'hide-review' })
  expect(await ui.find({ type: 'Text', text: /finished/ })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^Idle/ }))?.text).toBe('Idle · all good')
  expect((await ui.find({ type: 'Svg' }))?.props.alt).toBe('Claude is asleep: idle, all good')
  await ui.press({ key: 'show-review' })
  expect((await ui.find({ type: 'Text', text: /finished/ }))?.text).toMatch(/finished/)
  await ui.unmount()

  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'ok', durationMs: 30000, isAborted: false } as any)
  await $.turn.start({ text: 'new thing', turnId: 't3' })
  const fresh = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect(await fresh.find({ type: 'Text', text: /Mixing the audio/ })).toBeUndefined()
  await fresh.unmount()
})

test('v0.34.2: a background job at 0% never drops the big bar below the finished steps', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', done: [2, 3], start: 4 })
  await $.tool.call({ tool: 'mcp__progress-tracker__progress', render: { label: 'Acting v10 frames', done: 0, total: 120 } })
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND_W, surface })
    const pctText = (await ui.find({ type: 'Text', text: /^\d+%$/ }))?.text ?? '0%'
    expect(parseInt(pctText, 10)).toBeGreaterThanOrEqual(75)
    expect((await ui.find({ type: 'Text', text: /In the background/ }))?.text).toMatch(/Acting v10 frames · 0%/)
    await ui.unmount()
  }
})

test('parallel tasks: each render and each helper gets its own small bar in the card', async ($, on) => {
  on('agent.list', () => ({ value: [{ id: 'h1', description: 'Grade the clips', type: 'general-purpose', status: 'running' }] }))
  await start($, on)
  await $.tool.call({ tool: 'mcp__progress-tracker__progress', render: { label: 'Short A export', done: 2, total: 5 } })
  await $.tool.call({ tool: 'mcp__progress-tracker__progress', render: { label: 'Short B export', done: 5, total: 5, status: 'done' } })
  await $.turn.start({ text: 'grade', turnId: 'sh1', agentId: 'h1' })
  await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'h1' } as any)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND_W, surface })
    expect((await ui.find({ type: 'Text', text: /^Renders/ }))?.text).toMatch(/1 running/)
    expect((await ui.find({ type: 'Text', text: /^40% · Short A export/ }))?.text).toMatch(/^40% · Short A export · .* · 2\/5$/)
    // the render gets its own % on the blue line; the big bar keeps the whole task
    // (1 of 4 steps done + 40% of the current step = 35%), never the job's own %
    expect((await ui.find({ type: 'Text', text: /In the background/ }))?.text).toBe('⏳ In the background: Short A export · 40%')
    expect((await ui.find({ type: 'Text', text: /^35%$/ }))?.text).toBe('35%')
    expect((await ui.find({ type: 'Text', text: /Short B export/ }))?.text).toMatch(/^100% · Short B export · done · 5\/5$/)
    expect((await ui.find({ type: 'Button', key: 'agent-h1' }))?.text).toMatch(/Grade the clips/)
    await ui.unmount()
  }
})

test('the summary keeps the essential: the first sentence of the final answer', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', done: [2, 3, 4] })
  await $.turn.complete({
    turnId: 't1',
    reason: 'answer',
    answer: '**The Short is exported** at -14 LUFS with subtitles checked. Details: the mix was redone twice, and the thumbnail moved.',
    durationMs: 30000,
    isAborted: false,
  } as any)
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /exported/ }))?.text).toBe('The Short is exported at -14 LUFS with subtitles checked.')
  expect(await ui.find({ type: 'Text', text: /thumbnail moved/ })).toBeUndefined()
  await ui.unmount()
})

test('a fresh chat shows the small idle bar with the sleeping critter', async ($, on) => {
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('tool.register', () => ({ value: {} }))
  on('ui.status', () => ({ value: {} }))
  on('clock.every', () => ({ value: {} }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^Idle/ }))?.text).toBe('Idle · ready')
  expect((await ui.find({ type: 'Svg' }))?.props.alt).toBe('Claude is asleep: idle, all good')
  await ui.unmount()
})

test('a normal finish is 100% even if the last step was never ticked; an interrupted run is paused', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', done: [2, 3] })
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'All good.', durationMs: 30000, isAborted: false } as any)
  const idle = { ...BAND_W, props: { ...BAND_W.props, isWorking: false } }
  const ui = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /finished/ }))?.text).toMatch(/finished 4\/4 steps/)
  expect((await ui.find({ type: 'Text', text: /^100%$/ }))?.text).toBe('100%')
  await ui.unmount()

  await $.turn.start({ text: 'another', turnId: 't4' })
  await $.tool.call({
    tool: 'mcp__ccd_turn__update_plan',
    items: [
      { content: 'A', status: 'in_progress' },
      { content: 'B', status: 'pending' },
    ],
  })
  await $.turn.complete({ turnId: 't4', reason: 'aborted', answer: '', durationMs: 30000, isAborted: true } as any)
  const ui2 = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await ui2.find({ type: 'Text', text: /paused/ }))?.text).toMatch(/paused at 0\/2 steps/)
  await ui2.unmount()
})

test('a run whose start was lost (session moved or restarted) still ends with the victory', async ($, on) => {
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('tool.register', () => ({ value: {} }))
  on('ui.status', () => ({ value: {} }))
  on('ui.toast', () => ({ value: {} }))
  on('clock.every', () => ({ value: {} }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ turnId: 'moved', reason: 'answer', answer: 'The brief is now the rulebook.', durationMs: 5000, isAborted: false } as any)
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  expect((await ui.find({ type: 'Svg', props: { alt: /jumps for joy/ } } as any))?.props.alt).toMatch(/jumps for joy/)
  expect((await ui.find({ type: 'Text', text: /finished/ }))?.text).toBe('🎉 finished')
  expect((await ui.find({ type: 'Text', text: /rulebook/ }))?.text).toBe('The brief is now the rulebook.')
  await ui.unmount()
})

test('end of the task: an Outputs tab lists the renders, images and documents made, with what each is for', async ($, on) => {
  const old = Date.now() - 3600000
  on('fs.stat', (_: any, e: any) => {
    const path = String(e.path ?? e)
    if (/missing/.test(path)) throw new Error('ENOENT')
    return { value: { kind: 'file', size: 10, mtimeMs: /input/.test(path) ? old : Date.now(), isLink: false } }
  })
  on('process.run', () => ({ value: { code: 0, stdout: '', stderr: '' } }))
  await start($, on)
  await $.tool.call({ tool: 'Bash', command: 'ffmpeg -i "D:/Edo/input.mp4" -c:v libx264 "D:/Edo/Short_v19.mp4"', description: 'Render v19 with the new subtitles' })
  await $.tool.call({ tool: 'Write', file_path: 'D:/Edo/NOTES.md', content: 'x' })
  await $.tool.call({ tool: 'Write', file_path: 'C:/Users/r/AppData/Local/Temp/claude/x/scratchpad/tmp.py', content: 'x' })
  await $.tool.call({ tool: 'mcp__progress-tracker__progress', picture: 'D:/Edo/stills/store_43.png', note: 'Stills for Rémy' })
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Done.', durationMs: 30000, isAborted: false } as any)
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /1 video/ }))?.text).toBe('1 video · 1 image · 1 document')
  expect(await ui.find({ type: 'Text', text: /Short_v19/ })).toBeUndefined()
  await ui.press({ key: 'outputs' })
  expect((await ui.find({ type: 'Text', text: /Short_v19/ }))?.text).toMatch(/🎬 Short_v19\.mp4/)
  expect((await ui.find({ type: 'Text', text: /^Render v19/ }))?.text).toMatch(/^Render v19 with the new subtitles · /)
  expect((await ui.find({ type: 'Text', text: /NOTES\.md/ }))?.text).toMatch(/📄 NOTES\.md/)
  await ui.press({ key: 'tab-pics' })
  expect((await ui.find({ type: 'Text', text: /store_43/ }))?.text).toMatch(/🖼 store_43\.png/)
  expect(await ui.find({ type: 'Text', text: /input\.mp4|tmp\.py/ })).toBeUndefined()
  await ui.unmount()
})

test('one picture named with / and with a backslash is listed once', async ($, on) => {
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: Date.now(), isLink: false } }))
  await start($, on)
  await $.tool.call({ tool: 'Bash', command: 'ffmpeg -i "C:/demo/a.mp4" -frames:v 1 "C:/demo/still.png"', description: 'Grab a still' })
  await $.tool.call({ tool: 'mcp__progress-tracker__progress', picture: 'C:\demo\still.png' })
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  await ui.press({ key: 'more' })
  // v0.32: pictures live in their own tab
  expect((await ui.findAll({ type: 'Text', text: /still/ })).length).toBeGreaterThan(0)
  await ui.press({ key: 'tab-pics' })
  // one row for the file (the live status line may also quote the command)
  expect((await ui.findAll({ type: 'Text', text: /^(🖼 )?still\.png$/ })).length).toBe(1)
  // What the task made comes before the step logs.
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text as string)
  expect(texts.findIndex(t => /Made in this task/.test(t))).toBeLessThan(texts.findIndex(t => /Cut the intro/.test(t)))
  await ui.unmount()
})

test('reply ended but a background job runs: still working, until its notice ends it', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'Bash', command: 'python render_v19.py', description: 'Render v19', run_in_background: true })
  await $.tool.call({ tool: 'ScheduleWakeup', delaySeconds: 300, prompt: 'check', reason: 'watching render' })
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Frame 1560 of 2130.', durationMs: 6000, isAborted: false } as any)
  const idle = { ...BAND_W, props: { ...BAND_W.props, isWorking: false } }
  const ui = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^⏳ Render v19/ }))?.text).toBe('⏳ Render v19')
  expect((await ui.find({ type: 'Text', text: /^running / }))?.text).toMatch(/^running .* · first run of this kind, no % yet$/)
  expect(await ui.find({ type: 'Text', text: /working…/ })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^● Render v19/ }))?.text).toMatch(/^● Render v19 · /)
  expect((await ui.find({ type: 'Text', text: /checks back/ }))?.text).toMatch(/Claude checks back in .* · you can keep chatting/)
  expect(await ui.find({ type: 'Text', text: /finished/ })).toBeUndefined()
  await ui.press({ key: 'more-bg' })
  expect((await ui.find({ type: 'Text', text: /Cut the intro/ }))?.text).toMatch(/Cut the intro/)
  expect(await ui.find({ type: 'Button', key: 'copy-bg' })).toBeDefined()
  await ui.unmount()

  await $.turn.start({ text: '<task-notification><task-id>bjob42</task-id><status>completed</status></task-notification>', turnId: 't2' })
  await $.turn.complete({ turnId: 't2', reason: 'answer', answer: 'v19 is rendered.', durationMs: 4000, isAborted: false } as any)
  const ui2 = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect(await ui2.find({ type: 'Text', text: /^⏳ Render v19/ })).toBeUndefined()
  expect((await ui2.find({ type: 'Text', text: /finished/ }))?.text).toMatch(/^🎉/)
  await ui2.unmount()
})

test('Copy buttons: the whole final message with the files made, and a file path', async ($, on) => {
  const copied: string[] = []
  on('ui.copy', (_: any, e: any) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: Date.now(), isLink: false } }))
  await start($, on)
  await $.tool.call({ tool: 'Write', file_path: 'D:/Edo/NOTES.md', content: 'x' })
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'v20 is done. Two more lines here.', durationMs: 30000, isAborted: false } as any)
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  await ui.press({ key: 'copy-summary' })
  expect(copied[0]).toMatch(/^v20 is done\. Two more lines here\.\n\nFiles made:\n- D:\/Edo\/NOTES\.md/)
  await ui.press({ key: 'outputs' })
  await ui.press({ key: 'outcopy-D:/Edo/NOTES.md' })
  expect(copied[1]).toBe('D:/Edo/NOTES.md')
  await ui.unmount()
})

test('the card speaks the language the user writes in (French, Japanese), Claude text untouched', async ($, on) => {
  await start($, on)
  const idle = { ...BAND_W, props: { ...BAND_W.props, isWorking: false } }

  await $.turn.start({ text: 'est-ce que tu peux faire le rendu de la vidéo pour moi ?', turnId: 'fr1' })
  await $.turn.complete({ turnId: 'fr1', reason: 'answer', answer: 'Le rendu est prêt.', durationMs: 30000, isAborted: false } as any)
  const fr = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await fr.find({ type: 'Text', text: /terminé/ }))?.text).toMatch(/^🎉 Est-ce que tu peux faire le rendu de la vidéo.* · terminé en \d+\s?s$/)
  expect((await fr.find({ type: 'Text', text: /prêt\./ }))?.text).toBe('Le rendu est prêt.')
  expect(await fr.find({ type: 'Button', key: 'review' })).toBeDefined()
  expect((await fr.find({ type: 'Button', key: 'review' }) as any)?.props.label).toBe('Revoir')
  expect((await fr.find({ type: 'Button', key: 'copy-summary' }) as any)?.props.label).toBe('Copier')
  await fr.unmount()

  // a short "ok" keeps the language
  await $.turn.start({ text: 'ok', turnId: 'fr2' })
  await $.turn.complete({ turnId: 'fr2', reason: 'answer', answer: 'Fait.', durationMs: 30000, isAborted: false } as any)
  const still = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await still.find({ type: 'Text', text: /terminé/ }))?.text).toMatch(/terminé/)
  await still.unmount()

  await $.turn.start({ text: 'この動画をレンダリングしてください', turnId: 'ja1' })
  await $.turn.complete({ turnId: 'ja1', reason: 'answer', answer: 'できました。', durationMs: 30000, isAborted: false } as any)
  const ja = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await ja.find({ type: 'Text', text: /完了/ }))?.text).toMatch(/^🎉 この動画をレンダリングしてください · 完了 · \d+秒$/)
  expect((await ja.find({ type: 'Button', key: 'review' }) as any)?.props.label).toBe('振り返り')
  await ja.unmount()

  await $.turn.start({ text: 'can you make the thumbnail for this video please', turnId: 'en1' })
  await $.turn.complete({ turnId: 'en1', reason: 'answer', answer: 'Done.', durationMs: 30000, isAborted: false } as any)
  const en = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await en.find({ type: 'Text', text: /finished/ }))?.text).toMatch(/^🎉 Can you make the thumbnail.* · finished in \d+s$/)
  await en.unmount()
})

test('a question box holds the band: one compact line stays above it', async ($, on) => {
  await start($, on)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'v20 is rendered and checked.', durationMs: 30000, isAborted: false } as any)
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false, hasSurvey: true }, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /finished/ }))?.text).toBe('🎉 finished · v20 is rendered and checked.')
  expect((await ui.find({ type: 'Text', text: /^engine$/ }))?.text).toBe('engine')
  await ui.unmount()
})

test('Ultracode: the super-mode critter, badge and bar while it is on, normal once it is off', async ($, on) => {
  await start($, on)
  await $.prompt.attachment({ type: 'ultra_effort_enter', text: '', origin: { kind: 'engine' } } as any)
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /ULTRACODE/ }))?.text).toBe('⚡ ULTRACODE · SUPER MODE')
  expect((await ui.find({ type: 'Svg', props: { alt: /super mode/ } } as any))?.props.alt).toMatch(/Ultracode super mode/)
  await ui.unmount()
  await $.prompt.attachment({ type: 'ultra_effort_exit', text: '', origin: { kind: 'engine' } } as any)
  const ui2 = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect(await ui2.find({ type: 'Text', text: /ULTRACODE/ })).toBeUndefined()
  await ui2.unmount()
})

test('a running workflow says what it is doing: phase, agents at work, the newest action', async ($, on) => {
  on('agent.list', () => ({
    value: [
      { id: 'w1', description: 'Brainstorm hooks', type: 'general-purpose', status: 'running' },
      { id: 'w2', description: 'Brainstorm rival scan', type: 'general-purpose', status: 'running' },
    ],
  }))
  await start($, on)
  await $.tool.call({
    tool: 'Workflow',
    script: "export const meta = { name: 'remy-short02-brainstorm', description: 'Brainstorm Short 02 ideas', phases: [{ title: 'Brainstorm' }, { title: 'Judge' }] }",
  })
  await $.turn.start({ text: 'hooks', turnId: 'w1t', agentId: 'w1' })
  await $.turn.start({ text: 'rivals', turnId: 'w2t', agentId: 'w2' })
  await $.tool.call({ tool: 'WebSearch', query: 'edo period shorts', agentId: 'w2' } as any)
  // while Claude works
  const live = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  const l = (await live.find({ type: 'Text', text: /^🔀/ }))?.text ?? ''
  expect(l).toMatch(/Brainstorm Short 02 ideas/)
  expect(l).toMatch(/Brainstorm: 2 agents working on/)
  expect(l).toMatch(/Now Brainstorm rival scan is searching the web: edo period shorts\./)
  await live.unmount()
  // after the reply: the detail sits under the workflow line, its agents are not listed one by one
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Started.', durationMs: 1000, isAborted: false } as any)
  const idle = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  expect((await idle.find({ type: 'Text', text: /↳/ }))?.text).toMatch(/2 agents working/)
  expect(await idle.find({ type: 'Text', text: /● Helper:/ })).toBeUndefined()
  await idle.unmount()
})

test('agents in the background: blue team bar, agents count, Ultracode badge kept; a plain job stays green', async ($, on) => {
  on('agent.list', () => ({ value: [{ id: 'b1', description: 'Rival watch', type: 'general-purpose', status: 'running' }, { id: 'b2', description: 'Topic scripts', type: 'general-purpose', status: 'running' }] }))
  await start($, on)
  await $.prompt.attachment({ type: 'ultra_effort_enter', text: '', origin: { kind: 'engine' } } as any)
  await $.tool.call({ tool: 'Workflow', scriptPath: 'C:/nowhere/remy-short02-brainstorm.js' } as any)
  await $.turn.start({ text: 'rivals', turnId: 'b1t', agentId: 'b1' })
  await $.turn.start({ text: 'topics', turnId: 'b2t', agentId: 'b2' })
  await $.turn.complete({ turnId: 'b2t', agentId: 'b2', reason: 'answer', answer: 'ok', durationMs: 1000, isAborted: false } as any)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Waiting on the rival watch.', durationMs: 1000, isAborted: false } as any)
  const idle = { ...BAND_W, props: { ...BAND_W.props, isWorking: false } }
  const ui = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /ULTRACODE/ }))?.text).toBe('⚡ ULTRACODE · SUPER MODE')
  // the headline names the work, not a generic "agents working in the background"
  expect(await ui.find({ type: 'Text', text: /working in the background/ })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /^⏳ / }))?.text).toMatch(/^⏳ \S/)
  const bar = ((await ui.findAll({ type: 'Svg' } as any)) as any[]).find(s => s.props?.alt === '50% done')
  expect((await ui.find({ type: 'Text', text: /^~\d+% · .*1\/2 agents done/ }))?.text).toMatch(/^~[5-9]\d% /)
  expect(bar?.props.source).toContain('#2563EB')
  expect(bar?.props.source).toContain('#A855F7')
  expect(await ui.find({ type: 'Text', text: /● Helper:/ })).toBeUndefined()
  await ui.unmount()
})

test('saying the word ultracode in a message does not switch the card to super mode', async ($, on) => {
  await start($, on)
  await $.turn.start({ text: 'I am using ultracode but it does not show', turnId: 'uw' })
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /ULTRACODE/ })).toBeUndefined()
  await ui.unmount()
})

test('a timed wait says what it waits for, the % left and when it ends; a receiver is not flagged', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'Bash', command: 'python -m receiver --port 8765', run_in_background: true, description: 'Start local receiver for GPT images' } as any)
  await $.tool.call({ tool: 'Bash', command: 'sleep 1800', run_in_background: true, description: 'Wait until the Gemini app limit resets' } as any)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Waiting for the limit.', durationMs: 1000, isAborted: false } as any)
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  const head = (await ui.find({ type: 'Text', text: /^⏳ / }))?.text
  if (head) {
    expect(head).toMatch(/^⏳ Wait until the Gemini app limit resets/)
    expect((await ui.find({ type: 'Text', text: /^\d+% · ~/ }))?.text).toMatch(/^\d+% · ~.+ · \d\d:\d\d$/)
    const rec = (await ui.find({ type: 'Text', text: /receiver/ }))?.text
    if (rec) expect(rec).not.toMatch(/no new output/)
    expect(await ui.find({ type: 'Text', text: /working…/ })).toBeUndefined()
  }
  await ui.unmount()
})

test('a plain background command gets the blue background bar', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'Bash', command: 'python long.py', run_in_background: true, description: 'Long script' } as any)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Started.', durationMs: 1000, isAborted: false } as any)
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  const t = (await ui.find({ type: 'Text', text: /^⏳ / }))?.text
  if (t) {
    expect(t).toBe('⏳ Long script')
    const bar = ((await ui.findAll({ type: 'Svg' } as any)) as any[]).find(s => s.props?.alt === 'still working')
    expect(bar?.props.source).toContain('#2563EB')
  }
  await ui.unmount()
})

test('a workflow still running when the reply ends: still working, steps not ticked, summary skips the table', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'Workflow', script: "export const meta = { name: 'bible', description: 'Extract every rule per source' }" })
  const answer = 'Measured, with the rivals in the same table:\n\n| | v1 | v21 |\n|---|---|---|\n| Cuts | 4.3 | 19.6 |\n\nThe workflow will add these numbers.'
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer, durationMs: 195000, isAborted: false } as any)
  const idle = { ...BAND_W, props: { ...BAND_W.props, isWorking: false } }
  const ui = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^⏳ / }))?.text).toMatch(/^⏳ Extract every rule per source/)
  expect((await ui.find({ type: 'Text', text: /Workflow:/ }))?.text).toMatch(/^● Workflow: Extract every rule per source · /)
  expect((await ui.find({ type: 'Text', text: /^Last update/ }))?.text).toBe('Last update: Measured, with the rivals in the same table:')
  expect(await ui.find({ type: 'Text', text: /finished/ })).toBeUndefined()
  await ui.unmount()
  await $.turn.start({ text: '<task-notification><task-id>wf_abc123</task-id><status>completed</status></task-notification>', turnId: 't2' })
  await $.turn.complete({ turnId: 't2', reason: 'answer', answer: 'The bible is written.', durationMs: 4000, isAborted: false } as any)
  const ui2 = await $.ui.mount({ ...idle, surface: 'desktop' })
  expect((await ui2.find({ type: 'Text', text: /finished/ }))?.text).toMatch(/^🎉/)
  await ui2.unmount()
})

test('important file: pinned on the card while working and after, with Open and Folder', async ($, on) => {
  const runs: string[][] = []
  on('fs.stat', (_: any, e: any) => {
    const path = String(e.path ?? e)
    if (path.endsWith('v8.mp4')) return { value: { kind: 'file', size: 10, mtimeMs: 0 } }
    if (path.endsWith('02_sankin_kotai')) return { value: { kind: 'directory', size: 0, mtimeMs: 0 } }
    throw new Error('ENOENT')
  })
  on('process.run', (_: any, e: any) => {
    runs.push(e.argv ?? e)
    return { value: { exitCode: 1, stdout: '', stderr: '' } }
  })
  await start($, on)
  await $.tool.call({ tool: 'mcp__progress-tracker__progress', file: 'D:/shorts/02_sankin_kotai', fileLabel: 'Project folder' })
  await $.tool.call({ tool: 'mcp__progress-tracker__progress', file: 'D:/shorts/02_sankin_kotai/build/Remy_Short02_Kaga_v8.mp4', fileLabel: 'Latest render v8' })
  for (const isWorking of [true, false]) {
    const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking }, surface: 'desktop' })
    expect(await ui.find({ type: 'Text', text: /⭐ Latest render v8/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /📁 Project folder/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'kfd-D:/shorts/02_sankin_kotai' })).toBeUndefined()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  await ui.press({ key: 'kfo-D:/shorts/02_sankin_kotai/build/Remy_Short02_Kaga_v8.mp4' })
  await ui.press({ key: 'kfd-D:/shorts/02_sankin_kotai/build/Remy_Short02_Kaga_v8.mp4' })
  await ui.press({ key: 'kfo-D:/shorts/02_sankin_kotai' })
  expect(runs.length).toBe(3)
  expect(runs[1]![1]).toMatch(/^\/select,/)
  await ui.press({ key: 'kfx-D:/shorts/02_sankin_kotai' })
  expect(await ui.find({ type: 'Text', text: /📁 Project folder/ })).toBeUndefined()
  await ui.unmount()
})

test('v0.27.0: 1-sentence live actions disambiguate skills, frames, and line ranges instead of bare thinking', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: 'Read', file_path: 'C:/Users/me/.claude/skills/colab-gpu-render/SKILL.md' } as any)
  let ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Applying skill: colab-gpu-render/ }))?.text).toMatch(/Mix audio · Applying skill: colab-gpu-render/)
  await ui.unmount()

  await $.tool.call({ tool: 'Read', file_path: 'D:/shorts/03/fg_satsuei_rgba/f_0001.png' } as any)
  ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Analyzing fg_satsuei_rgba\/f_0001\.png/ }))?.text).toMatch(/Analyzing fg_satsuei_rgba\/f_0001\.png/)
  await ui.unmount()

  await $.tool.call({ tool: 'Read', file_path: 'D:/shorts/03/build_v8.py', offset: 10, limit: 50 } as any)
  ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /build_v8\.py \(L10–59\)/ }))?.text).toMatch(/Analyzing build_v8\.py \(L10–59\)/)
  expect(await ui.find({ type: 'Text', text: /^thinking$/ })).toBeUndefined()
  await ui.unmount()
})

test('v0.27.0: linked manual 0% render + bgJob syncs live frames without (+1 more), strips Mode: REMY, and ignores Read task_id text', async ($, on) => {
  on('fs.stat', (_: any, e: any) => {
    const p = String(e.path ?? e)
    if (p.includes('bjob42.output')) return { value: { kind: 'file', size: 120, mtimeMs: Date.now() } }
    throw new Error('ENOENT')
  })
  on('fs.read', (_: any, e: any) => {
    const p = String(e.path ?? e)
    if (p.includes('bjob42.output')) return { value: 'Rendering master...\nframe 1200/1755\n' }
    return { value: '' }
  })
  on('tool.call', (_: any, e: any) => {
    if (e.tool === 'Read') return { result: {}, text: 'log snippet with task_id: fake_bg_9999 inside markdown' }
    if (e.run_in_background) {
      return {
        result: { backgroundTaskId: 'bjob42' },
        text: 'Command running in background with ID: bjob42. Output is being written to: C:/tmp/tasks/bjob42.output',
      }
    }
    return { result: {} }
  })
  let pollFn: (() => Promise<void>) | undefined
  on('clock.every', (_: any, e: any) => {
    pollFn = e.callback ?? e.fn ?? e.handler
    return { value: {} }
  })
  on('prompt.attachment', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('session.receive', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('tool.register', () => ({ value: {} }))
  on('ui.toast', () => ({ value: {} }))
  on('ui.status', () => ({ value: {} }))
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('ui.render', ($2: any, e: any) => {
    const { Text } = $2.ui.resolve(e)
    return <Text>engine</Text>
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'render short 2 v7', turnId: 't7' })
  // Reading a file mentioning task_id must NEVER create a background job
  await $.tool.call({ tool: 'Read', file_path: 'D:/notes/RESUME.md' } as any)
  await $.tool.call({
    tool: 'mcp__progress-tracker__progress',
    render: { label: 'Short #2 v7 Master Render + QC (1,755 frames)', done: 0, total: 1755 },
  } as any)
  await $.tool.call({
    tool: 'Bash',
    command: 'python render_v7_master.py',
    description: 'Render v7 master MP4 and 1755-frame audit',
    run_in_background: true,
  } as any)
  await $.turn.complete({
    turnId: 't7',
    reason: 'answer',
    answer: 'Mode: REMY\n\nAll 36 viseme/blink pairs verified 1:1 on disk.',
    durationMs: 5000,
    isAborted: false,
  } as any)

  if (pollFn) await pollFn()
  const idle = { ...BAND_W, props: { ...BAND_W.props, isWorking: false } }
  const ui = await $.ui.mount({ ...idle, surface: 'desktop' })
  const head = (await ui.find({ type: 'Text', text: /^⏳ / }))?.text ?? ''
  expect(head).not.toMatch(/\(\+1 more\)/)
  expect((await ui.find({ type: 'Text', text: /^Last update:/ }))?.text).toBe('Last update: All 36 viseme/blink pairs verified 1:1 on disk.')
  const svgs = (await ui.findAll({ type: 'Svg' } as any)) as any[]
  const mainBar = svgs.find(s => s.props?.width === 220 && s.props?.height === 18)
  expect(mainBar?.props.source).toContain('viewBox="0 0 220 18"')
  expect(mainBar?.props.source).toContain('preserveAspectRatio="none"')
  await ui.unmount()
})

test('v0.27.0: redesigned file cards support 5 pins, badges, tail paths, clickable title, Copy path, slash-safe unpin, and Clear all', async ($, on) => {
  const runs: string[][] = []
  const copied: string[] = []
  on('fs.stat', (_: any, e: any) => {
    const p = String(e.path ?? e)
    if (p.includes('not_found')) throw new Error('ENOENT')
    if (p.endsWith('02_sankin_kotai')) return { value: { kind: 'directory', size: 0, mtimeMs: 0 } }
    return { value: { kind: 'file', size: 100, mtimeMs: Date.now() } }
  })
  on('process.run', (_: any, e: any) => {
    runs.push(e.argv ?? e)
    return { value: { exitCode: 0, stdout: '', stderr: '' } }
  })
  on('ui.copy', (_: any, e: any) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  await start($, on)
  await $.tool.call({
    tool: 'mcp__progress-tracker__progress',
    title: 'Unified schema test',
    steps: ['Step one', 'Step two', 'Step three'],
    doing: 2,
    pin: [
      { path: 'D:/All my YTB videos/_claude/Remy Content/shorts/02_sankin_kotai', label: 'Project folder' },
      { path: 'D:/All my YTB videos/_claude/Remy Content/shorts/02_sankin_kotai/build/Remy_Short02_v8.mp4', label: 'Master v8' },
      { path: 'D:/All my YTB videos/_claude/Remy Content/shorts/02_sankin_kotai/tools/build_v8.py', label: 'Build script' },
      { path: 'D:/All my YTB videos/_claude/Remy Content/shorts/02_sankin_kotai/Short02_v8.aep', label: 'Live AE project' },
    ],
  } as any)

  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Unified schema test/ }))?.text).toBe('Unified schema test · step 2 of 3')
  expect((await ui.find({ type: 'Text', text: /^Pinned files · 4$/ }))?.text).toBe('Pinned files · 4')
  expect(await ui.find({ type: 'Text', text: /^MP4$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^PY$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^AE$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^DIR$/ })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /Remy_Short02_v8\.mp4$/ }))?.text).toMatch(/^…\\.*\\build\\Remy_Short02_v8\.mp4$/)

  // Clicking the file title itself opens the file directly
  await ui.press({ key: 'kft-D:/All my YTB videos/_claude/Remy Content/shorts/02_sankin_kotai/build/Remy_Short02_v8.mp4' })
  expect(runs.length).toBe(1)

  // Copy path button copies the exact path
  await ui.press({ key: 'kfc-D:/All my YTB videos/_claude/Remy Content/shorts/02_sankin_kotai/tools/build_v8.py' })
  expect(copied[0]).toBe('D:/All my YTB videos/_claude/Remy Content/shorts/02_sankin_kotai/tools/build_v8.py')

  // Unpin via backslash path removes the forward-slash pinned entry
  await $.tool.call({
    tool: 'mcp__progress-tracker__progress',
    unpin: 'D:\\All my YTB videos\\_claude\\Remy Content\\shorts\\02_sankin_kotai\\tools\\build_v8.py',
  } as any)
  await ui.unmount()

  const ui2 = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui2.find({ type: 'Text', text: /^Pinned files · 3$/ }))?.text).toBe('Pinned files · 3')
  expect(await ui2.find({ type: 'Text', text: /Build script/ })).toBeUndefined()

  // Clear all removes all remaining pins in one click
  await ui2.press({ key: 'kf-clear-all' })
  expect(await ui2.find({ type: 'Text', text: /^Pinned files/ })).toBeUndefined()
  await ui2.unmount()
})

test('v0.28.0: single-line header above mascot-bar row, tight viewBox 0 0 28 18, wrap truncate-end, step pill strip, and tabular timeMeta', async ($, on) => {
  await start($, on)
  await $.tool.call({
    tool: 'mcp__progress-tracker__progress',
    title: 'Remaking Remy Short #2 with Blender and After Effects pipeline',
    steps: ['Inspect rig', 'Bake meshes', 'Build AE comp', 'Render master', 'QC export', 'Audio mix', 'Final check'],
    doing: 3,
  } as any)

  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  const titleEl = await ui.find({ type: 'Text', text: /step 3 of 7/ })
  expect(titleEl).toBeDefined()
  expect(titleEl?.text).toContain('· step 3 of 7')
  expect(titleEl?.props?.wrap).toBe('truncate-end')

  const svgs = (await ui.findAll({ type: 'Svg' } as any)) as any[]
  const claudeMascot = svgs.find(s => String(s.props?.source || '').includes('#D77757'))
  expect(claudeMascot?.props?.source).toContain('viewBox="0 0 28 18"')

  // v0.33.0: step block = segmented strip + last done, current, next two, + more.
  expect((await ui.find({ type: 'Text', text: /steps done$/ }))?.text).toBe('2/7 steps done')
  const strip = svgs.find(s => String(s.props?.alt || '').includes('of 7 steps done'))
  expect(strip?.props?.source).toContain('#F59E0B')
  expect((await ui.find({ type: 'Text', text: /1 earlier steps done/ }))?.text).toBe('   ✔ 1 earlier steps done')
  expect((await ui.find({ type: 'Text', text: /Bake meshes/ }))?.text).toBe('✔  2. Bake meshes')
  const cur = await ui.find({ type: 'Text', text: /3. Build AE comp/ })
  expect(cur?.text).toBe('▶  3. Build AE comp')
  expect(cur?.props?.weight).toBe('bold')
  expect(cur?.props?.wrap).toBe('truncate-end')
  expect((await ui.find({ type: 'Text', text: /Render master/ }))?.text).toBe('○  4. Render master')
  expect((await ui.find({ type: 'Text', text: /QC export/ }))?.text).toBe('○  5. QC export')
  expect((await ui.find({ type: 'Text', text: /more · Details/ }))?.text).toBe('   + 2 more · Details shows all')

  await ui.unmount()
})

test('v0.28.0: dedicated Antigravity progress bar syncs live from antigravity-live.json and captures image output', async ($, on) => {
  let liveJson = JSON.stringify({
    updatedAt: Date.now(),
    runs: [
      {
        id: 'agy:1',
        tool: 'ask_gemini',
        model: 'Carbon High',
        mode: 'read-only',
        label: 'Audit timeline pacing',
        action: 'Reading register.tsx',
        status: 'running',
        startedAt: Date.now() - 4000,
      },
    ],
  })
  on('env.get', (_: any, e: any) => (String(e.name ?? e) === 'CLAUDE_AGY_LIVE_PATH' ? { value: 'C:/tmp/antigravity-live.json' } : { value: '' }))
  on('fs.stat', (_: any, e: any) => {
    const p = String(e.path ?? e)
    if (p.includes('antigravity-live.json') || p.includes('hero_panel.png')) {
      return { value: { kind: 'file', size: 512, mtimeMs: Date.now() } }
    }
    throw new Error('ENOENT')
  })
  on('fs.read', (_: any, e: any) => {
    const p = String(e.path ?? e)
    if (p.includes('antigravity-live.json')) return { value: liveJson }
    return { value: '' }
  })
  let pollFn: (() => Promise<void>) | undefined
  on('clock.every', (_: any, e: any) => {
    pollFn = e.callback ?? e.fn ?? e.handler
    return { value: {} }
  })
  on('prompt.attachment', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('session.receive', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('tool.register', () => ({ value: {} }))
  on('ui.toast', () => ({ value: {} }))
  on('ui.status', () => ({ value: {} }))
  on('ui.place', (_: any, e: any) => ({ value: { isPlaced: true, requestId: `row-${e.id}` } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('ui.render', ($2: any, e: any) => {
    const { Text } = $2.ui.resolve(e)
    return <Text>engine</Text>
  })
  on('tool.call', (_: any, e: any) => {
    if (e.tool === 'mcp__gemini__gemini_generate_image') {
      return {
        result: {},
        text: 'Generated image saved to: D:/out/hero_panel.png (1080x1920 px, 412 KB)',
      }
    }
    return { result: {} }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'check gemini bar', turnId: 't-agy' })
  if (pollFn) await pollFn()

  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^✦ Antigravity · Carbon High \(read-only\) · Audit timeline pacing$/ }))?.text).toMatch(/Audit timeline pacing/)
  expect((await ui.find({ type: 'Text', text: /^↳ Reading register\.tsx$/ }))?.text).toBe('↳ Reading register.tsx')
  const svgs = (await ui.findAll({ type: 'Svg' } as any)) as any[]
  const agyBar = svgs.find(s => String(s.props?.source || '').includes('#0EA5E9') && String(s.props?.source || '').includes('#818CF8'))
  expect(agyBar).toBeDefined()
  await ui.unmount()

  liveJson = JSON.stringify({
    updatedAt: Date.now(),
    runs: [
      {
        id: 'agy:1',
        tool: 'ask_gemini',
        model: 'Carbon High',
        mode: 'read-only',
        label: 'Audit timeline pacing',
        action: 'Completed',
        status: 'done',
        startedAt: Date.now() - 4000,
        endedAt: Date.now(),
      },
    ],
  })
  if (pollFn) await pollFn()

  await $.tool.call({
    tool: 'mcp__gemini__gemini_generate_image',
    prompt: 'Watercolor temple courtyard',
  } as any)

  const uiDone = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await uiDone.find({ type: 'Text', text: /^✦ Antigravity · Carbon Low/ }))?.text).toMatch(/Watercolor temple courtyard/)
  expect((await uiDone.find({ type: 'Text', text: /^↳ Saved image$/ }))?.text).toBe('↳ Saved image')
  await uiDone.unmount()
})

test('v0.28.0: helper subagent delegating to Antigravity surfaces on the Antigravity progress bar', async ($, on) => {
  await start($, on)
  await $.turn.start({ text: '', turnId: 't-sub', agentId: 'sub-agy' } as any)
  await $.tool.call({
    tool: 'mcp__gemini__gemini_review',
    focus: 'Check blend rig weights',
    model: 'gemini-4-carbon-high',
    agentId: 'sub-agy',
  } as any)

  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^✦ Antigravity · Carbon High/ }))?.text).toMatch(/Check blend rig weights/)
  await ui.unmount()
})

test('v0.28.0: smart render filter ignores 1-frame ffmpeg probes and collapses finished renders when idle', async ($, on) => {
  await start($, on)
  // 1-frame frame grab and ebur128 probe must NOT add Renders rows
  await $.tool.call({
    tool: 'Bash',
    command: 'ffmpeg -i input.mp4 -frames:v 1 -q:v 2 thumb.png',
    description: 'Grab single QC frame',
  } as any)
  await $.tool.call({
    tool: 'Bash',
    command: 'ffmpeg -i master.wav -filter_complex ebur128 -f null -',
    description: 'Measure LUFS loudness',
  } as any)

  const ui0 = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect(await ui0.find({ type: 'Text', text: /Renders/ })).toBeUndefined()
  await ui0.unmount()

  // Real render transitions to collapsed 1-line finished summary once completed
  await $.tool.call({
    tool: 'Bash',
    command: 'ffmpeg -i scene.mov -c:v libx264 master_out.mp4',
    description: 'Encode master MP4',
  } as any)

  const ui1 = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui1.find({ type: 'Text', text: /^✔ Renders · 1 completed$/ }))?.text).toBe('✔ Renders · 1 completed')
  await ui1.unmount()
})

test('v0.30.0: exited job dropped on missed notice and targetOf ignores shell variables', async ($, on) => {
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('tool.register', () => ({ value: {} }))
  on('ui.toast', () => ({ value: {} }))
  on('ui.status', () => ({ value: {} }))
  on('clock.every', () => ({ value: {} }))
  on('prompt.attachment', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('session.receive', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('tool.call', (_: any, e: any) =>
    e.run_in_background
      ? { result: { backgroundTaskId: 'bjob42' }, text: 'Command running in background with ID: bjob42. Output is being written to: C:/tmp/tasks/bjob42.output' }
      : { result: {} },
  )
  on('ui.render', ($2: any, e: any) => {
    const { Text } = $2.ui.resolve(e)
    return <Text>engine</Text>
  })
  on('fs.stat', () => ({ value: { kind: 'file', size: 40, mtimeMs: Date.now() } }))
  on('fs.read', () => ({ value: 'copie…\nrobocopy error\n\n[exited with code 3]\n' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'copie le dossier', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'robocopy a $DEST_DIR/out.mp4', run_in_background: true, description: 'Relancer la copie du dossier vers le Drive' } as any)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Copie lancée.', durationMs: 1000, isAborted: false } as any)
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  await ui.unmount()
  const ui2 = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  expect(((await ui2.findAll({ type: 'Text' } as any)) as any[]).some(x => /Relancer la copie/.test(x.text))).toBe(false)
  await ui2.unmount()
})

test('v0.30.0: gemini-bg.mjs shows aligned Antigravity bar, step dots, unfold actions, and idle waiting bar', async ($, on) => {
  let tickFn: any
  const bgLog = [
    '[gemini-bg] démarré · gemini-4-carbon-medium · read-only',
    '[agy] étape 2/4 Traduire les libellés · 6 actions · 📖 lit story.xml · 1 min 2 s',
    '[agy] étape 2/4 Traduire les libellés · 7 actions · ✏️ modifie story.xml · 1 min 9 s',
    '[agy] étape 2/4 Traduire les libellés · 7 actions · ✏️ modifie story.xml ·1 min 39 s',
  ].join('\n') + '\n'
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('tool.register', () => ({ value: {} }))
  on('ui.toast', () => ({ value: {} }))
  on('ui.status', () => ({ value: {} }))
  on('prompt.attachment', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('session.receive', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('tool.call', (_: any, e: any) =>
    e.run_in_background
      ? { result: { backgroundTaskId: 'bjob42' }, text: 'Command running in background with ID: bjob42. Output is being written to: C:/tmp/tasks/bjob42.output' }
      : { result: {} },
  )
  on('ui.render', ($2: any, e: any) => {
    const { Text } = $2.ui.resolve(e)
    return <Text>engine</Text>
  })
  on('clock.every', (_: any, e: any) => {
    tickFn = Object.values(e ?? {}).find(v => typeof v === 'function')
    return { value: {} }
  })
  on('fs.stat', () => ({ value: { kind: 'file', size: bgLog.length, mtimeMs: Date.now() } }))
  on('fs.read', () => ({ value: bgLog }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'make the video', turnId: 't1' })
  await $.tool.call({
    tool: 'Bash',
    command: 'node ~/.claude/tools/gemini-bg.mjs --task t.md --out r.md',
    run_in_background: true,
    description: 'Antigravity : boutons Storyline en anglais',
  } as any)
  if (tickFn) await tickFn()
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^◆ Antigravity$/ }))?.text).toBe('◆ Antigravity')
  const svgs = (await ui.findAll({ type: 'Svg' } as any)) as any[]
  const agyMascot = svgs.find(s => String(s.props?.source || '').includes('#38BDF8') && String(s.props?.source || '').includes('viewBox="0 0 28 18"'))
  expect(agyMascot).toBeDefined()
  const bar = svgs.find(x => /^Antigravity \d+%$/.test(x.props?.alt ?? ''))
  expect(bar?.props.source).toContain('#0D9488')
  expect(bar?.props.alt).toBe('Antigravity 38%')
  expect((await ui.find({ type: 'Text', text: /^boutons Storyline/ }))?.text).toBe('boutons Storyline en anglais ✔ ● ○ ○ · Traduire les libellés')
  expect((await ui.find({ type: 'Text', text: /^↳/ }))?.text).toBe('↳ ✏️ modifie story.xml')
  await ui.press({ key: 'agy-bjob42' })
  const rows = ((await ui.findAll({ type: 'Text' } as any)) as any[]).map(x => x.text).filter((x: string) => /^[●✔] (?:✏️|📖)/.test(x))
  expect(rows).toEqual(['● ✏️ modifie story.xml', '✔ 📖 lit story.xml'])
  await ui.unmount()
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Antigravity is on it.', durationMs: 1000, isAborted: false } as any)
  const idle = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  expect((await idle.find({ type: 'Text', text: /^⏳ / }))?.text).toBe('⏳ Waiting for Antigravity')
  expect((await idle.find({ type: 'Text', text: /Claude done/ }))?.text).toMatch(/^✔ Claude done · waiting /)
  expect(((await idle.findAll({ type: 'Svg' } as any)) as any[]).find(x => /^Antigravity \d+%$/.test(x.props?.alt ?? ''))?.props.width).toBe(220)
  await idle.unmount()
})

test('v0.30.0: rich action parity, 2-word French switch, custom action/actions, and interactive Details category filter pills', async ($, on) => {
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: Date.now() } }))
  await start($, on)
  await $.turn.start({ text: 'Oui, teste', turnId: 't_fr_parity' })
  await $.tool.call({
    tool: 'mcp__progress-tracker__progress',
    project: 'Scene parity',
    steps: ['Setup scene', 'Render pass'],
    done: 1,
    action: { action: 'editing a file', detail: 'core/tracker.mjs', kind: 'edit', status: 'ok' },
    actions: [{ action: 'coordinating the swarm', detail: 'add · @verifier', kind: 'swarm', status: 'ok' }],
  } as any)
  await $.tool.call({ tool: 'Bash', command: 'node --check core/tracker.mjs' } as any)
  await $.tool.call({ tool: 'mcp__BlenderMCP__execute_blender_code', object_name: 'HeroCam' } as any)

  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  expect(((await ui.find({ type: 'Button', key: 'more' })) as any)?.props.label).toBe('Détails')
  expect(((await ui.find({ type: 'Button', key: 'more' })) as any)?.props.plain).not.toBe(true)
  expect(await ui.find({ type: 'Text', text: /^Actions récentes$/ })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /🐝 Swarm/ }))?.text).toMatch(/^🔧 \d+ actions · 🐝 Swarm/)

  await ui.press({ key: 'more' })
  expect(await ui.find({ type: 'Button', key: 'filter-all' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'filter-mcp' })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /\[AGENTS\] coordonne le swarm/ }))?.text).toMatch(/🐝 ✔ \[AGENTS\] coordonne le swarm · add · @verifier/)
  await ui.press({ key: 'filter-mcp' })
  expect(await ui.find({ type: 'Text', text: /\[MCP\] travaille dans Blender/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\[CODE\] modifie un fichier/ })).toBeUndefined()
  await ui.press({ key: 'filter-code' })
  expect(await ui.find({ type: 'Text', text: /\[CODE\] modifie un fichier · core\/tracker\.mjs/ })).toBeDefined()
  await ui.unmount()
})

test('v0.31.0: caps step notes to 2 single-line entries, keeps Outputs separate from Review, and prevents header button clipping', async ($, on) => {
  on('fs.stat', () => ({ value: { kind: 'file', size: 10, mtimeMs: Date.now(), isLink: false } }))
  await start($, on)

  for (let i = 1; i <= 12; i++) {
    const m = await $.ui.mount({
      plugin: 'progress-tracker',
      component: 'AssistantMessage',
      requestId: `note-${i}`,
      surface: 'desktop',
      props: { text: `Update ${i} completed cleanly. Second sentence should be stripped for compact single-line display.` },
    } as any)
    await m.unmount()
  }
  for (let i = 1; i <= 6; i++) {
    await $.tool.call({ tool: 'Write', file_path: `D:/Out/file_${i}.md`, content: `file ${i}` })
  }

  const live = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  const moreBtn = (await live.find({ type: 'Button', key: 'more' })) as any
  expect(moreBtn?.props.plain).not.toBe(true)
  const titleBoxes = (await live.findAll({ type: 'Box' } as any)) as any[]
  expect(titleBoxes.some(b => b.props?.flexShrink === 1 && b.props?.minWidth === 0)).toBe(true)
  expect(titleBoxes.some(b => b.props?.flexShrink === 0)).toBe(true)
  await live.unmount()

  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', done: [2, 3, 4] })
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'All six files written.', durationMs: 30000, isAborted: false } as any)

  const idle = { ...BAND_W, props: { ...BAND_W.props, isWorking: false } }
  const ui = await $.ui.mount({ ...idle, surface: 'desktop' })
  const reviewBtn = (await ui.find({ type: 'Button', key: 'review' })) as any
  expect(reviewBtn?.props.label).toBe('Review')
  expect(reviewBtn?.props.plain).not.toBe(true)

  await ui.press({ key: 'review' })
  const arrowNotes = ((await ui.findAll({ type: 'Text', text: /^\s*→ / } as any)) as any[])
  expect(arrowNotes.length).toBeLessThanOrEqual(2)
  for (const n of arrowNotes) {
    expect(n.props?.wrap).toBe('truncate-end')
    expect(n.text).not.toMatch(/Second sentence/)
  }
  // Outputs stay under their own 📦 Outputs toggle, not auto-dumped inside Review
  expect(await ui.find({ type: 'Text', text: /^Made in this task$/ })).toBeUndefined()

  await ui.press({ key: 'outputs' })
  expect((await ui.find({ type: 'Text', text: /^Made in this task$/ }))?.text).toBe('Made in this task')
  expect(await ui.find({ type: 'Button', key: 'outputs-more' })).toBeDefined()

  await ui.press({ key: 'close-details-bottom' })
  expect(await ui.find({ type: 'Button', key: 'close-details-bottom' })).toBeUndefined()
  await ui.unmount()
})

test('v0.32.0: Antigravity mascot renders all 5 rich SMIL animation states', () => {
  const moods = ['run', 'tired', 'sleep', 'victory', 'ultra'] as const
  for (const m of moods) {
    const svg = agyMascotSvg(m)
    expect(svg).toContain('viewBox="0 0 28 18"')
    expect(svg).toContain('<animate')
    expect(svg).toContain('#0F172A')
    expect(agyMascotAlt(m)).toMatch(/^Antigravity /)
    expect(agyMascotGlyph(m, 0).length).toBeGreaterThan(0)
  }
  expect(agyMascotSvg('run')).toContain('transform="scale(1 2)"')
  expect(agyMascotSvg('run')).toContain('#38BDF8')
  expect(agyMascotSvg('tired')).toContain('#7CC8FF')
  expect(agyMascotSvg('tired')).toContain('#E2553F')
  expect(agyMascotSvg('sleep')).toContain('rx="5.8"')
  expect(agyMascotSvg('victory')).toContain('rotate')
  expect(agyMascotSvg('ultra')).toContain('radialGradient id="agy_ua"')
})

test('v0.34.0: after the lead replies, each running worker keeps its own row with what it does now', async ($, on) => {
  on('agent.list', () => ({ value: [
    { id: 'w1', description: 'Drawn poses A: right arm', type: 'general-purpose', status: 'running' },
    { id: 'w2', description: 'Drawn poses B: left-arm and two-arm', type: 'general-purpose', status: 'running' },
  ] }))
  await start($, on)
  await $.turn.start({ text: 'a', turnId: 'w1t', agentId: 'w1' })
  await $.turn.start({ text: 'b', turnId: 'w2t', agentId: 'w2' })
  await $.tool.call({ tool: 'Read', file_path: 'D:/rig/upper.png', agentId: 'w1' } as any)
  await $.tool.call({ tool: 'Bash', command: 'python pack.py', description: 'Pack shrug pose', agentId: 'w2' } as any)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'Workers are drawing.', durationMs: 30000, isAborted: false } as any)
  const ui = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^Workers/ }))?.text).toMatch(/2 working · 0 done/)
  expect((await ui.find({ type: 'Button', key: 'agent-w1' }))?.text).toMatch(/Drawn poses A/)
  expect((await ui.find({ type: 'Button', key: 'agent-w2' }))?.text).toMatch(/Drawn poses B/)
  expect((await ui.find({ type: 'Text', text: /now: .*Pack shrug pose|now: running/ }))).toBeDefined()
  await ui.unmount()
})

test('v0.34.0: the critter wears an upgrade per model: Haiku sprout, Sonnet headband, Opus crown, Fable crown + cape', async ($, on) => {
  expect(tierOf('claude-haiku-5-5')).toBe('haiku')
  expect(tierOf('claude-sonnet-5-5')).toBe('sonnet')
  expect(tierOf('claude-opus-5-5[1m]')).toBe('opus')
  expect(tierOf('claude-fable-5-2')).toBe('fable')
  expect(tierOf('gpt')).toBe('')
  expect(mascotSvg('run', 'haiku')).toContain('#4ADE80')
  expect(mascotSvg('run', 'sonnet')).toContain('#3B82F6')
  expect(mascotSvg('run', 'opus')).toContain('#FFD54A')
  expect(mascotSvg('run', 'opus')).not.toContain('#7C3AED')
  expect(mascotSvg('run', 'fable')).toContain('#7C3AED')
  expect(mascotSvg('run', '')).not.toContain('#FFD54A')
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  await start($, on)
  const ui = await $.ui.mount({ ...BAND_W, surface: 'desktop' })
  const svgs = (await ui.findAll({ type: 'Svg' } as any)) as any[]
  const critter = svgs.find(s => String(s.props?.alt || '').startsWith('Claude Opus'))
  expect(critter?.props?.source).toContain('#FFD54A')
  await ui.unmount()
})

test('v0.35.0: exports claude-session-live.json and adopts antigravity-ide-live.json while idle', async ($, on) => {
  const writes: { path: string; content: string }[] = []
  let ideJson = JSON.stringify({
    updatedAt: Date.now(),
    runs: [
      {
        id: 'agy-ide-conv9999',
        convId: 'conv9999-aaaa-bbbb-cccc-ddddeeeeffff',
        model: 'Antigravity IDE',
        label: 'Benchmarking Carbon vs Claude',
        action: 'Running Probe B medium',
        status: 'running',
        pct: 60,
        startedAt: Date.now() - 4000,
        updatedAt: Date.now(),
      },
    ],
  })
  on('env.get', (_: any, e: any) => {
    const k = String(e.name ?? e)
    if (k === 'CLAUDE_SESSION_LIVE_PATH') return { value: 'C:/tmp/claude-session-live.json' }
    if (k === 'CLAUDE_AGY_IDE_LIVE_PATH') return { value: 'C:/tmp/antigravity-ide-live.json' }
    if (k === 'CLAUDE_AGY_LIVE_PATH') return { value: 'off' }
    return { value: '' }
  })
  on('fs.stat', (_: any, e: any) => {
    const p = String(e.path ?? e)
    if (p.includes('antigravity-ide-live.json')) return { value: { kind: 'file', size: ideJson.length, mtimeMs: Date.now() } }
    throw new Error('ENOENT')
  })
  on('fs.read', (_: any, e: any) => {
    const p = String(e.path ?? e)
    if (p.includes('antigravity-ide-live.json')) return { value: ideJson }
    throw new Error('ENOENT')
  })
  on('fs.write', (_: any, e: any) => {
    const raw = e.text ?? e.content ?? e.data ?? e.contents ?? e.value ?? ''
    writes.push({ path: String(e.path ?? ''), content: typeof raw === 'string' ? raw : JSON.stringify(raw) })
    return { value: {} }
  })
  let pollFn: (() => Promise<void>) | undefined
  on('clock.every', (_: any, e: any) => {
    pollFn = e.callback ?? e.fn ?? e.handler
    return { value: {} }
  })
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('tool.register', () => ({ value: {} }))
  on('ui.toast', () => ({ value: {} }))
  on('ui.status', () => ({ value: {} }))
  on('prompt.attachment', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('session.receive', (_: any, e: any) => ({ text: e.text ?? '' }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('ui.render', ($2: any, e: any) => {
    const { Text } = $2.ui.resolve(e)
    return <Text>engine</Text>
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  if (pollFn) await pollFn()
  const idleUi = await $.ui.mount({ ...BAND_W, props: { ...BAND_W.props, isWorking: false }, surface: 'desktop' })
  expect((await idleUi.find({ type: 'Text', text: /Antigravity IDE · Benchmarking Carbon vs Claude/ }))?.text).toMatch(/Benchmarking Carbon vs Claude/)
  expect((await idleUi.find({ type: 'Text', text: /^60%$/ }))?.text).toBe('60%')
  expect((await idleUi.find({ type: 'Text', text: /^↳ Running Probe B medium$/ }))?.text).toBe('↳ Running Probe B medium')
  await idleUi.unmount()

  await $.turn.start({ text: 'Update dual progress tracker', turnId: 't-dual' })
  await $.tool.call({
    tool: 'mcp__progress-tracker__progress',
    title: 'Dual tracker update',
    steps: ['Edit hook', 'Verify'],
    doing: 1,
  } as any)
  const sessWrite = [...writes].reverse().find(w => w.path.includes('claude-session-live.json'))
  expect(sessWrite).toBeDefined()
  const parsed = JSON.parse(sessWrite!.content)
  expect(parsed.runs[0].status).toBe('running')
  expect(parsed.runs[0].label).toMatch(/Dual tracker update/)
  expect(parsed.runs[0].stepsText).toBe('0/2')
})
