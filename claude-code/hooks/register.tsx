import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { agyBarSvg, agyMascotAlt, agyMascotGlyph, agyMascotSvg, mascotAlt, mascotGlyph, mascotSvg, setMascotTier, tierOf } from './mascot'
import type { MascotMood } from './mascot'
import { T, detectLang, setLang } from './i18n'
import type { Lang } from './i18n'
import type { ActionFilter, Activity, AgentRow, AgyPast, AgyRun, Issue, LogEntry, Plan, Render, Row, Step, Output, BgJob, KeyFile, Tab } from '../types'

// progress-tracker: a progress card IN the conversation.
// - Each request gets a card placed in the chat ($.ui.place): critter, bar, step, time left.
// - Each finished step leaves a one-line "✔ Step done" row; the live card follows the work.
// - At the end the card becomes the run's summary (critter asleep), or a problem card.
// - The chat's own "working" line carries the progress as text.
// - Small failures Claude recovers from are "hiccups": no red, no buttons. Red and the
//   fix buttons are for big problems only: the run ended on an unresolved error, three
//   failures in a row, an API error, or no new action for 3 minutes.

const PLAN_TOOL = 'mcp__ccd_turn__update_plan'
const OWN_TOOL = 'mcp__progress-tracker__progress'
const PLUGIN = 'progress-tracker'
const STALL_MS = 3 * 60 * 1000
// A background job only gets a warning after 15 min of silence, and only once it has printed something.
const BG_STALL_MS = 15 * 60 * 1000
const BIG_STREAK = 3
const GREEN = '#22c55e'
const GREEN_HI = '#4ade80'
const RED = '#ef4444'
const RED_HI = '#f87171'
const BLUE = '#2563EB'
const BLUE_HI = '#38BDF8'

const plan = atom({ plugin: 'progress-tracker', key: 'plan' } as const, { project: '', steps: [], note: '', updatedAt: 0 } as Plan, {
  shape: 'plan-1',
})
const activity = atom(
  { plugin: 'progress-tracker', key: 'activity' } as const,
  { isWorking: false, lastAction: '', lastAt: 0, turnAt: 0, calls: 0 } as Activity,
  { shape: 'activity-1' },
)
const tick = atom({ plugin: 'progress-tracker', key: 'tick' } as const, 0)
const log = atom({ plugin: 'progress-tracker', key: 'log' } as const, [] as LogEntry[], { shape: 'log-2' })
const issue = atom({ plugin: 'progress-tracker', key: 'issue' } as const, null as Issue | null, { shape: 'issue-2' })
const pictures = atom({ plugin: 'progress-tracker', key: 'pictures' } as const, [] as string[], { shape: 'pictures-1' })
const renders = atom({ plugin: 'progress-tracker', key: 'renders' } as const, [] as Render[], { shape: 'renders-1' })
const rows = atom({ plugin: 'progress-tracker', key: 'rows' } as const, [] as Row[], { shape: 'rows-1' })
const agents = atom({ plugin: 'progress-tracker', key: 'agents' } as const, [] as AgentRow[], { shape: 'agents-1' })
const skills = atom({ plugin: 'progress-tracker', key: 'skills' } as const, [] as string[], { shape: 'skills-1' })
// Finished helpers (actions, ms), kept across requests: how long a helper usually takes.
// Finished background jobs by kind of name ("render final v#"), kept across requests: how long they usually take.
const jobHistory = atom({ plugin: 'progress-tracker', key: 'jobHistory' } as const, [] as { key: string; ms: number }[], { shape: 'jh-1' })
// "Render final v9b" and "Render final v10" are the same kind of job.
const jobKey = (label: string) => label.toLowerCase().replace(/\bv\d+[a-z]?\b/g, 'v#').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()
// The file a command writes: -o/--out/--output X, else the last media path in it.
function targetOf(cmd: string): string {
  const m = cmd.match(/(?:\s-o|--out(?:put)?(?:[-_]?(?:file|path))?)[=\s]+("[^"]+"|'[^']+'|\S+)/i)
  const media = [...cmd.matchAll(/("[^"]+\.(?:mp4|mov|mkv|webm|wav|mp3|png|gif)"|'[^']+\.(?:mp4|mov|mkv|webm|wav|mp3|png|gif)'|[^\s"']+\.(?:mp4|mov|mkv|webm|wav|mp3|png|gif))/gi)]
  const raw = m?.[1] ?? media[media.length - 1]?.[1] ?? ''
  const path = raw.replace(/^["']|["']$/g, '')
  // A shell variable ($d, ${n}, %OUT%, $env:X) is only known when the command runs: nothing to watch.
  return /\$|%[^%\s]+%/.test(path) ? '' : path
}
const sizeText = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} KB`)
const helperHistory = atom({ plugin: 'progress-tracker', key: 'helperHistory' } as const, [] as { calls: number; ms: number }[], { shape: 'hh-1' })
const focus = atom({ plugin: 'progress-tracker', key: 'focus' } as const, '')
// The Antigravity task whose last actions are unfolded ('' = none).
const agyOpen = atom({ plugin: 'progress-tracker', key: 'agyOpen' } as const, '')
const outputs = atom({ plugin: 'progress-tracker', key: 'outputs' } as const, [] as Output[], { shape: 'outputs-1' })
// Important files the user must be able to open in one click (latest render, deliverable), newest first.
const keyFiles = atom({ plugin: 'progress-tracker', key: 'keyFiles' } as const, [] as KeyFile[], { shape: 'keyfiles-1' })
const unpinned = atom({ plugin: 'progress-tracker', key: 'unpinned' } as const, {} as Record<string, number>, { shape: 'unpinned-1' })
const clearedPinsAt = atom({ plugin: 'progress-tracker', key: 'clearedPinsAt' } as const, 0)
const outputsOpen = atom({ plugin: 'progress-tracker', key: 'outputsOpen' } as const, false)
const viewTab = atom({ plugin: 'progress-tracker', key: 'tab' } as const, 'overview' as Tab)
const outputsAll = atom({ plugin: 'progress-tracker', key: 'outputsAll' } as const, false)
const bgJobs = atom({ plugin: 'progress-tracker', key: 'bgJobs' } as const, [] as BgJob[], { shape: 'bgjobs-1' })
const wakeAt = atom({ plugin: 'progress-tracker', key: 'wakeAt' } as const, 0)
const lang = atom({ plugin: 'progress-tracker', key: 'lang' } as const, 'en')
const ultra = atom({ plugin: 'progress-tracker', key: 'ultra' } as const, false)
const reviewOpen = atom({ plugin: 'progress-tracker', key: 'reviewOpen' } as const, false)
const reviewHidden = atom({ plugin: 'progress-tracker', key: 'reviewHidden' } as const, false)
const expanded = atom({ plugin: 'progress-tracker', key: 'expanded' } as const, false)
const actionFilter = atom({ plugin: 'progress-tracker', key: 'actionFilter' } as const, 'all' as ActionFilter)
const agyRuns = atom({ plugin: 'progress-tracker', key: 'agyRuns' } as const, [] as AgyRun[], { shape: 'agyruns-1' })
const agyHistory = atom({ plugin: 'progress-tracker', key: 'agyHistory' } as const, [] as AgyPast[], { shape: 'agyhist-1' })
const modelTier = atom({ plugin: 'progress-tracker', key: 'modelTier' } as const, '')
const agyExpanded = atom({ plugin: 'progress-tracker', key: 'agyExpanded' } as const, false)

const FRIENDLY: Record<string, string> = {
  Bash: 'running a command',
  PowerShell: 'running a command',
  Read: 'reading a file',
  Edit: 'editing a file',
  Write: 'writing a file',
  NotebookEdit: 'editing a notebook',
  Grep: 'searching files',
  Glob: 'searching files',
  Agent: 'a helper agent is working',
  Task: 'a helper agent is working',
  WebSearch: 'searching the web',
  WebFetch: 'reading a web page',
  Skill: 'loading a skill',
  ToolSearch: 'loading tools',
  Workflow: 'starting a workflow',
  Monitor: 'watching a task',
  ScheduleWakeup: 'scheduling a check-back',
  [PLAN_TOOL]: 'updating the plan',
  [OWN_TOOL]: 'updating progress',
  mcp__ccd_turn__wrap_up: 'wrapping up',
}

const IMAGE_RE = /[A-Za-z]:[\\/][^"'\n|<>*?]+?\.(?:png|jpe?g|webp|gif)|\/[^"'\s|<>*?]+?\.(?:png|jpe?g|webp|gif)/gi
// A render is a command that RUNS a renderer (start of a command line), not one that mentions the word.
const RENDER_RE = /(?:^|[\n;&|(])\s*(?:npx\s+|python\s+-m\s+)?(?:ffmpeg|aerender|remotion\s+render|hyperframes\s+render|blender\b[^\n]*\s-b\b)/i
const NON_RENDER_FFMPEG_RE = /-frames:v\s+1\b|-vframes\s+1\b|-f\s+null\b|\bebur128\b|\bvolumedetect\b|\bsilencedetect\b/i
const AGY_TOOL_RE = /^mcp__(?:gemini|antigravity)__(.+)$/i
const AGY_CLI_RE = /(?:^|[\s;&|"'\\/])agy(?:\.exe)?\s+/i
const AGY_VICTORY_MS = 45000
const CLOCK_MS = 2000
const INTERNAL = new Set([PLAN_TOOL, OWN_TOOL, 'mcp__ccd_turn__wrap_up', 'TaskStop', 'ToolSearch', 'TaskOutput'])
const BG_CAPABLE_TOOLS = new Set(['Bash', 'PowerShell', 'Monitor', 'Workflow'])
const TERMINAL_LOG_RE = /\b(?:ALL\s+\d+\s+.*PASSED!?|Render complete!?|Export complete!?|DONE:\s+\S+\.(?:mp4|mov|mkv|wav)|muxing overhead:)/i
const GENERIC_BASENAME_RE = /^(?:index|main|app|register|server|client|route|page|layout|styles|style|config|types|utils|helpers|test|tests|readme|resume|handoff|claude|agents)\.[a-z0-9]+$|^f?[_-]?\d{2,6}\.(?:png|jpe?g|webp)$/i

function oneLine(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function isRenderCommand(cmd: string): boolean {
  if (!cmd || NON_RENDER_FFMPEG_RE.test(cmd)) return false
  return RENDER_RE.test(cmd)
}

function prettyAgyModel(model: string): string {
  const s = model.toLowerCase()
  if (!s) return 'Carbon Medium'
  if (s.includes('carbon-low')) return 'Carbon Low'
  if (s.includes('carbon-medium')) return 'Carbon Medium'
  if (s.includes('carbon-high')) return 'Carbon High'
  return model
}

function agyDefaultMs(tool: string, model: string): number {
  const t = tool.toLowerCase()
  const m = model.toLowerCase()
  if (t.includes('image')) return 45000
  if (t.includes('review') || m.includes('high')) return 75000
  if (m.includes('low')) return 25000
  return 45000
}

function parseAgyCallMeta(tool: string, args: Record<string, unknown>): { tool: string; model: string; mode: string; label: string; action: string } | null {
  const mcpMatch = tool.match(AGY_TOOL_RE)
  if (mcpMatch?.[1]) {
    const fn = mcpMatch[1].replace(/-/g, '_')
    const rawModel = str(args.model) || (fn.includes('image') ? 'gemini-4-carbon-low' : fn.includes('review') || fn.includes('plan') || fn.includes('delegate') ? 'gemini-4-carbon-high' : 'gemini-4-carbon-medium')
    const model = prettyAgyModel(rawModel)
    const mode = fn.includes('image') ? 'image' : str(args.mode) || (args.yolo || args.skipPermissions ? 'workspace-write' : 'read-only')
    const label = short(oneLine(str(args.prompt) || str(args.focus) || str(args.question) || str(args.topic) || fn.replace(/_/g, ' ')), 60)
    const action = fn.includes('image')
      ? 'Generating image in Antigravity'
      : fn.includes('review')
        ? `Reviewing with ${model}`
        : fn.includes('digest')
          ? `Digesting files with ${model}`
          : `Thinking with ${model}`
    return { tool: fn, model, mode, label, action }
  }
  if (tool === 'Bash' || tool === 'PowerShell') {
    const cmd = str(args.command)
    if (!AGY_CLI_RE.test(cmd)) return null
    if (args.run_in_background === true && /gemini-bg\.mjs/i.test(cmd)) return null
    const mm = cmd.match(/--model\s+["']?([^\s"']+)/i)?.[1] || ''
    const model = prettyAgyModel(mm || 'gemini-4-carbon-medium')
    const label = short(oneLine(str(args.description) || cmd.match(/(?:-p|--prompt)\s+["']([^"']+)/)?.[1] || plainCmd(cmd)), 60)
    return { tool: 'agy-cli', model, mode: cmd.includes('--sandbox') ? 'read-only' : 'cli', label, action: `Running agy (${model})` }
  }
  return null
}

function friendly(tool: string): string {
  if (FRIENDLY[tool]) return FRIENDLY[tool]
  const agyM = tool.match(AGY_TOOL_RE)
  if (agyM?.[1]) {
    const fn = agyM[1].replace(/-/g, '_')
    if (fn.includes('image')) return 'generating image in Antigravity'
    if (fn.includes('review')) return 'reviewing with Antigravity'
    if (fn.includes('digest')) return 'digesting files with Antigravity'
    return 'asking Antigravity'
  }
  if (tool === 'Swarm' || tool === 'swarm' || tool.startsWith('mcp__swarm') || tool.startsWith('mcp__claude-swarm')) return 'coordinating the swarm'
  if (tool.startsWith('mcp__AfterEffectsMCP') || tool.startsWith('mcp__after-effects')) return 'working in After Effects'
  if (tool.startsWith('mcp__PremierePro') || tool.startsWith('mcp__premiere')) return 'working in Premiere Pro'
  if (tool.startsWith('mcp__BlenderMCP') || tool.startsWith('mcp__blender')) return 'working in Blender'
  if (tool.startsWith('mcp__codex')) return 'consulting Codex'
  if (tool.startsWith('mcp__Claude_Browser') || tool.startsWith('mcp__claude-in-chrome') || tool.startsWith('mcp__playwright')) return 'using the browser'
  if (tool.startsWith('mcp__')) return (tool.split('__').pop() ?? tool).replace(/[_-]/g, ' ')
  return tool
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function short(s: string, n: number): string {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

// A raw command made readable: drop the leading "cd <folder> &&", keep the program and its main file.
function plainCmd(cmd: string): string {
  let c = cmd.replace(/^\s*(?:cd|Set-Location|pushd)\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/i, '').split(/\r?\n|&&|\|/)[0]!.trim()
  // a quoted path -> its file name; an unquoted path -> its file name
  c = c.replace(/(["'])([^"']*[\/])([^"'\/]*)\1/g, '$3').replace(/(?:[A-Za-z]:)?(?:[^\s"'\/]*[\/])+([^\s"'\/]+)/g, '$1')
  return c
}

function shortFilePathLabel(filePath: string, offset?: unknown, limit?: unknown): { label: string; isSkill: boolean; isImage: boolean; skillName: string } {
  const clean = filePath.trim().replace(/[\\/]+$/, '')
  const parts = clean.split(/[\\/]/).filter(Boolean)
  const base = parts[parts.length - 1] ?? clean
  const parent = parts.length >= 2 ? parts[parts.length - 2]! : ''
  if (/^skill\.md$/i.test(base) && parent) {
    return { label: parent, isSkill: true, isImage: false, skillName: parent }
  }
  const isImage = /\.(?:png|jpe?g|webp|gif|bmp)$/i.test(base)
  const needParent = parent && (GENERIC_BASENAME_RE.test(base) || (isImage && /^(?:R\d+|frame\d*|still\d*|crop\d*)\./i.test(base)))
  let label = needParent ? `${parent}/${base}` : base
  const offNum = typeof offset === 'number' && offset > 0 ? offset : 0
  const limNum = typeof limit === 'number' && limit > 0 ? limit : 0
  if (!isImage && (offNum > 0 || limNum > 0)) {
    const start = Math.max(1, offNum || 1)
    const end = limNum > 0 ? start + limNum - 1 : 0
    label += end >= start ? ` (L${start}–${end})` : ` (L${start}+)`
  }
  return { label: short(label, 72), isSkill: false, isImage, skillName: '' }
}

function describeToolAction(tool: string, e: Record<string, unknown>): { activeLabel: string; afterLabel: string; detail: string } {
  if (tool === 'Read' || tool === 'Write' || tool === 'Edit' || tool === 'NotebookEdit') {
    const raw = str(e.file_path) || str(e.notebook_path)
    if (!raw) return { activeLabel: friendly(tool), afterLabel: 'Analyzing next step', detail: '' }
    const info = shortFilePathLabel(raw, tool === 'Read' ? e.offset : undefined, tool === 'Read' ? e.limit : undefined)
    if (info.isSkill && tool === 'Read') {
      return {
        activeLabel: `Loading skill: ${info.skillName}`,
        afterLabel: `Applying skill: ${info.skillName}`,
        detail: `skill: ${info.skillName}`,
      }
    }
    if (tool === 'Read') {
      return {
        activeLabel: `${info.isImage ? 'Inspecting' : 'Reading'} ${info.label}`,
        afterLabel: `Analyzing ${info.label}`,
        detail: info.label,
      }
    }
    if (tool === 'Write') {
      return { activeLabel: `Writing ${info.label}`, afterLabel: `Verifying ${info.label}`, detail: info.label }
    }
    return { activeLabel: `Editing ${info.label}`, afterLabel: `Verifying changes in ${info.label}`, detail: info.label }
  }
  if (tool === 'Bash' || tool === 'PowerShell') {
    const d = short(str(e.description) || plainCmd(str(e.command)), 72)
    return {
      activeLabel: d ? `Running: ${d}` : 'Running a command',
      afterLabel: d ? `Reviewing output: ${short(d, 56)}` : 'Reviewing command output',
      detail: short(str(e.description) || plainCmd(str(e.command)), 90),
    }
  }
  if (tool === 'Grep' || tool === 'Glob') {
    const p = short(str(e.pattern), 60)
    return {
      activeLabel: p ? `Searching files: ${p}` : 'Searching files',
      afterLabel: p ? `Reviewing matches: ${p}` : 'Reviewing search matches',
      detail: short(str(e.pattern), 90),
    }
  }
  if (tool === 'WebSearch') {
    const q = short(str(e.query), 60)
    return {
      activeLabel: q ? `Searching the web: ${q}` : 'Searching the web',
      afterLabel: q ? `Reviewing search: ${q}` : 'Reviewing web results',
      detail: short(str(e.query), 90),
    }
  }
  if (tool === 'WebFetch') {
    const u = short(str(e.url).replace(/^https?:\/\/(www\.)?/, ''), 54)
    return { activeLabel: u ? `Reading web page: ${u}` : 'Reading a web page', afterLabel: 'Analyzing web page', detail: u }
  }
  if (tool === 'Skill') {
    const sk = short(str(e.skill) || str(e.name), 50)
    return { activeLabel: sk ? `Loading skill: ${sk}` : 'Loading a skill', afterLabel: sk ? `Applying skill: ${sk}` : 'Applying skill', detail: sk }
  }
  if (tool === 'Agent' || tool === 'Task') {
    const d = short(str(e.description) || str(e.prompt), 64)
    return { activeLabel: d ? `Delegating to helper: ${d}` : 'Running helper agent', afterLabel: d ? `Reviewing helper: ${d}` : 'Reviewing helper result', detail: short(str(e.description) || str(e.prompt), 90) }
  }
  if (tool === 'Swarm' || tool === 'swarm' || tool.startsWith('mcp__swarm') || tool.startsWith('mcp__claude-swarm')) {
    const w = str(e.name) || str(e.worker) || str(e.agent)
    const act = str(e.action)
    const d = short([act, w ? (w.startsWith('@') ? w : `@${w}`) : '', str(e.brief)].filter(Boolean).join(' · '), 90)
    return { activeLabel: d ? `Coordinating the swarm: ${short(d, 48)}` : 'Coordinating the swarm', afterLabel: 'Reviewing swarm status', detail: d }
  }
  if (tool === 'Workflow') {
    const d = short(str(e.description) || str(e.name) || parentBase(str(e.scriptPath)), 90)
    return { activeLabel: d ? `Starting a workflow: ${short(d, 48)}` : 'Starting a workflow', afterLabel: 'Workflow started', detail: d }
  }
  if (tool === OWN_TOOL) {
    const n = short(str(e.note), 90)
    return { activeLabel: n || 'Updating progress', afterLabel: n || 'Continuing work', detail: n }
  }
  const agyMeta = parseAgyCallMeta(tool, e)
  if (agyMeta) {
    const f = friendly(tool)
    const cap = f ? f.charAt(0).toUpperCase() + f.slice(1) : 'Asking Antigravity'
    return { activeLabel: agyMeta.label ? `${cap}: ${short(agyMeta.label, 48)}` : cap, afterLabel: `Reviewing Antigravity result (${agyMeta.model})`, detail: short(agyMeta.label, 72) }
  }
  if (tool.startsWith('mcp__')) {
    const segs = tool.split('__')
    const server = segs[1] ?? ''
    const serverTool = segs.length >= 3 ? `${server}/${segs.slice(2).join('_')}` : (segs.slice(2).join('__') || server).replace(/[_-]/g, ' ')
    const target =
      str(e.comp_name) ||
      str(e.object_name) ||
      (str(e.file_path) ? parentBase(str(e.file_path)) : '') ||
      (str(e.path) ? parentBase(str(e.path)) : '') ||
      str(e.prompt) ||
      str(e.query) ||
      str(e.url) ||
      str(e.name) ||
      (str(e.code) ? plainCmd(str(e.code)) : '')
    const detail = short([serverTool, target].filter(Boolean).join(' · '), 90)
    const f = friendly(tool)
    const cap = f ? f.charAt(0).toUpperCase() + f.slice(1) : tool
    return { activeLabel: detail ? `${cap}: ${short(detail, 48)}` : cap, afterLabel: `Continuing after ${f}`, detail }
  }
  const f = friendly(tool)
  const cap = f ? f.charAt(0).toUpperCase() + f.slice(1) : tool
  return { activeLabel: cap, afterLabel: `Continuing after ${f}`, detail: '' }
}

function detailOf(tool: string, e: Record<string, unknown>): string {
  return describeToolAction(tool, e).detail
}

function stripModePrefix(text: string): string {
  return text.replace(/^\s*Mode\s*:\s*(?:REMY|YOUTUBE|WORK|FR|EN)\b[\s:—-]*/i, '').trim()
}

// Claude's own update, as one plain line (markdown marks dropped).
function plainLine(text: string): string {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\r?\n/)
    .map(l => stripModePrefix(l))
    .filter(Boolean)
    .join(' ')
    .replace(/[*_`#>]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return stripModePrefix(cleaned)
}

// The essential: the first sentence of a text, kept short.
function firstSentence(text: string): string {
  const prose = text
    .replace(/```[\s\S]*?```/g, '\n')
    .split('\n')
    .map(l => stripModePrefix(l.trim()))
    .filter(l => l && !l.startsWith('|') && !/^#{1,6}\s/.test(l) && !/^[-=:| ]{3,}$/.test(l))
    .join('\n')
  // the first prose line, then its first sentence
  const one = plainLine(prose.split('\n')[0] || text)
  const cut = one.match(/^.{20,}?[.!?](?=\s|$)/)
  return short(cut ? cut[0] : one, 200)
}

// The task in one sentence, from the user's request, short enough for the card title.
function taskOf(text: string, n = 60): string {
  const clean = text
    .replace(/<([a-z_-]+)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[Image[^\]]*\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return ''
  let one = firstSentence(clean).replace(/^(ok(ay)?|hey|hi|so|also|and|please)[,\s]+/i, '').replace(/[.!?]+$/, '')
  if (!one) return ''
  one = one[0].toUpperCase() + one.slice(1)
  if (one.length <= n) return one
  const cut = one.slice(0, n - 1)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > n / 2 ? cut.slice(0, sp) : cut).replace(/[,;:\s]+$/, '')}…`
}

function parentBase(raw: string): string {
  const parts = raw.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean)
  if (parts.length === 0) return ''
  if (parts.length === 1) return parts[0]!
  const parent = parts[parts.length - 2]!
  const base = parts[parts.length - 1]!
  if (/^[A-Za-z]:$/.test(parent)) return base
  return `${parent}/${base}`
}

function kindOf(tool: string): string {
  if (INTERNAL.has(tool)) return 'internal'
  if (tool === 'Bash' || tool === 'PowerShell') return 'command'
  if (tool === 'Read') return 'read'
  if (tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit') return 'edit'
  if (tool === 'Grep' || tool === 'Glob') return 'search'
  if (tool.startsWith('mcp__Claude_Browser') || tool.startsWith('mcp__claude-in-chrome') || tool.startsWith('mcp__playwright')) return 'browser'
  if (tool === 'WebSearch' || tool === 'WebFetch') return 'web'
  if (tool === 'Swarm' || tool === 'swarm' || tool.startsWith('mcp__swarm') || tool.startsWith('mcp__claude-swarm')) return 'swarm'
  if (tool === 'Agent' || tool === 'Task') return 'agent'
  if (tool === 'Skill') return 'skill'
  return 'other'
}

function actionIcon(x: LogEntry): string {
  if (x.kind === 'step' || x.action === 'completed step') return '✔'
  if (x.kind === 'read') return '📖'
  if (x.action === 'writing a file' || x.action.startsWith('Writing ')) return '📝'
  if (x.kind === 'edit') return '✏️'
  if (x.kind === 'command') return '⚡'
  if (x.kind === 'search') return '🔍'
  if (x.kind === 'web' || x.kind === 'browser') return '🌐'
  if (x.kind === 'swarm' || x.action === 'coordinating the swarm') return '🐝'
  if (x.kind === 'agent' || x.action === 'starting a workflow') return '🤖'
  if (x.kind === 'skill') return '🧩'
  return '🔌'
}

function filterCategoryOf(x: LogEntry): Exclude<ActionFilter, 'all'> {
  if (x.kind === 'read' || x.kind === 'edit') return 'code'
  if (x.kind === 'command') return 'terminal'
  if (x.kind === 'search' || x.kind === 'web' || x.kind === 'browser') return 'search'
  if (x.kind === 'agent' || x.kind === 'swarm' || x.action === 'starting a workflow' || x.action === 'coordinating the swarm') return 'agents'
  return 'mcp'
}

const PHRASES: [string, string, string][] = [
  ['command', 'ran 1 command', 'ran # commands'],
  ['edit', 'edited 1 file', 'edited # files'],
  ['read', 'read 1 file', 'read # files'],
  ['search', 'searched once', 'searched # times'],
  ['browser', 'used the browser once', 'used the browser # times'],
  ['web', 'looked something up online', 'looked things up online # times'],
  ['agent', 'ran 1 helper agent', 'ran # helper agents'],
  ['skill', 'loaded 1 skill', 'loaded # skills'],
  ['other', 'used 1 other tool', 'used # other tools'],
]

// "Ran 4 commands, edited 2 files and read 1 file", like the chat's own summaries.
function summarize(entries: LogEntry[]): string {
  const parts = PHRASES.map(([kind, one, many]) => {
    const n = entries.filter(x => x.kind === kind).length
    return n === 0 ? '' : n === 1 ? one : many.replace('#', String(n))
  }).filter(Boolean)
  if (parts.length === 0) return ''
  const text = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

function isStatus(v: unknown): v is Step['status'] {
  return v === 'pending' || v === 'in_progress' || v === 'completed'
}

// Mirror the app's task list (update_plan) so no extra calls are needed.
function applyPlanCall(steps: Step[], e: Record<string, unknown>): Step[] {
  if (Array.isArray(e.items)) {
    return e.items
      .filter(
        (i): i is { content: string; status?: unknown } =>
          typeof i === 'object' && i !== null && typeof (i as { content?: unknown }).content === 'string',
      )
      .map(i => ({ content: i.content, status: isStatus(i.status) ? i.status : 'pending' }))
  }
  let next = steps.map(s => ({ ...s }))
  const set = (i: number, status: Step['status']) => {
    const s = next[i]
    if (s) s.status = status
  }
  if (e.advance === true) {
    set(
      next.findIndex(s => s.status === 'in_progress'),
      'completed',
    )
    set(
      next.findIndex(s => s.status === 'pending'),
      'in_progress',
    )
  }
  if (Array.isArray(e.done)) {
    for (const n of e.done) if (typeof n === 'number') set(n - 1, 'completed')
  }
  if (typeof e.start === 'number' && next[e.start - 1]) {
    next = next.map(s => (s.status === 'in_progress' ? { ...s, status: 'pending' as const } : s))
    set(e.start - 1, 'in_progress')
  }
  return next
}

type Progress = { total: number; done: number; pct: number; step: number; eta: string }

// Finished steps + a creeping share of the current one (each real action moves it,
// never past the next step); time left from the average finished step.
function measure(p: Plan, a: Activity, now: number): Progress {
  const total = p.steps.length
  const done = p.steps.filter(s => s.status === 'completed').length
  const cur = p.steps.find(s => s.status === 'in_progress')
  const calls = a.stepKey === (cur?.content ?? '') ? (a.stepCalls ?? 0) : 0
  const partial = 0.9 * (1 - Math.exp(-calls / 10))
  const pct = total ? Math.min(100, Math.round(((done + (cur ? partial : 0)) / total) * 100)) : Math.round(partial * 100)
  const durations = a.stepDurations ?? []
  let eta = ''
  if (total && done < total && durations.length) {
    const avg = durations.reduce((x, y) => x + y, 0) / durations.length
    const inStep = cur && a.stepStartedAt ? now - a.stepStartedAt : 0
    const left = Math.max(0, avg * (total - done) - inStep)
    // Too-quick steps say nothing useful about the rest; "almost done" only on the last step.
    if (avg >= 5000) eta = total - done <= 1 && left < 30000 ? 'almost done' : left < 30000 ? '' : `~${ago(left)} left`
  }
  return { total, done, pct, step: Math.min(done + 1, total), eta }
}

// A big problem, worth the person's attention. Hiccups Claude recovers from are not.
function bigProblem(a: Activity, bad: Issue | null, now: number): { isBig: boolean; stalled: boolean } {
  const stalled = a.isWorking && a.lastAt > 0 && now - a.lastAt > STALL_MS
  const isBig = stalled || (bad !== null && (bad.big === true || (a.failStreak ?? 0) >= BIG_STREAK))
  return { isBig, stalled }
}

// Why Claude has made no new action for a while, in one sentence, and whether something still moves.
async function stallWhy($: EngineInterface, now: number): Promise<{ text: string; alive: boolean; key: string }> {
  const a = await read($, activity)
  const quiet = ago(now - a.lastAt)
  const logs = await allLogs($)
  const inFlight = [...logs].reverse().find(x => x.state === 'running' && !x.agent && x.kind !== 'note' && x.kind !== 'internal')
  const jobs = (await read($, bgJobs)).filter(j => now - j.startedAt < BG_MAX_MS)
  const rs = (await read($, renders)).filter(r => r.status === 'running')
  const fresh = (t?: number) => !!t && now - t < 90000
  const agy = jobs.find(j => j.kind === 'antigravity')
  if (agy) {
    const st = agyStalled(agy, now)
    const k = agy.total ? `, step ${Math.min(agy.done ?? 1, agy.total)}/${agy.total}` : ''
    return st
      ? { text: `⚠ Waiting for Antigravity, which has made no new action for ${ago(st)}${k} (last: ${short(agyNowText(agy), 50)})`, alive: false, key: `agy-stuck:${agy.id}` }
      : { text: `⏳ Long, not stuck: Claude waits for Antigravity${k}, now: ${short(agyNowText(agy), 60)}`, alive: true, key: `agy:${agy.id}` }
  }
  const agyRun = (await read($, agyRuns)).find(r => r.status === 'running')
  if (agyRun) {
    return { text: `⏳ Long, not stuck: Claude waits for Antigravity (${agyRun.model}), now: ${short(agyRun.action || agyRun.label, 50)}`, alive: true, key: `agyrun:${agyRun.id}` }
  }
  const moving = jobs.find(j => fresh(j.lastOutputAt) || fresh(j.targetGrewAt)) ?? rs.find(r => r.total > 0)
  if (inFlight) {
    const what = `${inFlight.action}${inFlight.detail ? ` ${short(inFlight.detail, 50)}` : ''}`
    if (moving) return { text: `⏳ Long, not stuck: "${what}" has run for ${ago(now - inFlight.at)} and its output still moves`, alive: true, key: `tool:${inFlight.id}` }
    return { text: `⏳ Long: "${what}" has run for ${ago(now - inFlight.at)}, no result yet`, alive: true, key: `tool:${inFlight.id}` }
  }
  if (moving) {
    const label = 'label' in moving ? moving.label : ''
    return { text: `⏳ Long, not stuck: Claude waits for "${short(label, 50)}", which still writes output`, alive: true, key: `job:${label}` }
  }
  const silent = jobs.find(j => j.lastOutputAt && now - j.lastOutputAt > STALL_MS)
  if (silent) return { text: `⚠ Looks stuck: "${short(silent.label, 50)}" has written nothing for ${ago(now - (silent.lastOutputAt ?? now))}`, alive: false, key: `silent:${silent.id}` }
  return { text: `⏳ Long: no tool running for ${quiet}, Claude is thinking or writing a long answer`, alive: true, key: `think:${a.lastAt}` }
}

let stallSent = { key: '', at: 0 }
async function stallNotify($: EngineInterface): Promise<void> {
  const a = await read($, activity)
  const bad = await read($, issue)
  const now = Date.now()
  if (!bigProblem(a, bad, now).stalled) {
    stallSent = { key: '', at: 0 }
    return
  }
  const w = await stallWhy($, now)
  if (w.key === stallSent.key && now - stallSent.at < 5 * 60 * 1000) return
  const again = w.key === stallSent.key
  stallSent = { key: w.key, at: now }
  void toastT($, w.text)
  try {
    await $.ui.notify(T(`${again ? 'Still slow. ' : ''}${w.text}`), { title: T(w.alive ? 'Long task' : 'Task looks stuck') })
  } catch {
    // no channel: the card and the toast say it
  }
}

// Which Claude model runs this chat: the critter wears its upgrade (sprout, headband, crown, crown + cape).
async function syncTier($: EngineInterface): Promise<void> {
  try {
    const t = tierOf(await $.session.model())
    setMascotTier(t)
    if ((await read($, modelTier)) !== t) await update($, modelTier, () => t)
  } catch {
    // unknown model: plain critter
  }
}

let sessionRunId = ''
let lastSessionLiveSig = ''
let lastSessionLiveWriteAt = 0

async function flushClaudeSessionLive($: EngineInterface, force = false): Promise<void> {
  try {
    const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || ''
    const outPath =
      (await $.env.get('CLAUDE_SESSION_LIVE_PATH')) ||
      (home ? `${home.replace(/\\/g, '/')}/.claude/claude-session-live.json` : '')
    if (!outPath || outPath === 'off') return
    const now = Date.now()
    if (!sessionRunId) {
      let pid = 0
      try {
        pid = typeof process !== 'undefined' && process?.pid ? Number(process.pid) : 0
      } catch {
        pid = 0
      }
      sessionRunId = `claude-sess-${pid || Math.random().toString(36).slice(2, 10)}`
    }
    const p = await read($, plan)
    const a = await read($, activity)
    const bad = await read($, issue)
    const rs = await read($, rows)
    const agList = await read($, agents)
    const skList = await read($, skills)
    const tier = await read($, modelTier)
    const m = measure(p, a, now)
    const lastFinal = [...rs].reverse().find(r => r.state === 'final')
    const curStep = p.steps.find(s => s.status === 'in_progress')
    const workersWorking = agList.filter(x => x.status === 'running').length
    const workersTotal = agList.length
    const isWorking = Boolean(a.isWorking || workersWorking > 0)
    const isProblem = Boolean(!isWorking && (bad?.big || lastFinal?.outcome === 'problem'))
    const isVictory = Boolean(!isWorking && lastFinal?.finishedAt && now - lastFinal.finishedAt < AGY_VICTORY_MS)

    const sig = JSON.stringify([isWorking, isProblem, isVictory, m.done, m.total, m.pct, a.lastAction, p.project, tier, curStep?.content, workersWorking, workersTotal, skList.slice(0, 4)])
    if (!force && sig === lastSessionLiveSig && (!isWorking || now - lastSessionLiveWriteAt < 5000)) return
    lastSessionLiveSig = sig
    lastSessionLiveWriteAt = now

    type SessionLiveEntry = {
      id: string
      source: string
      tool: string
      model: string
      label: string
      action: string
      status: string
      pct: number
      doneSteps: number
      totalSteps: number
      stepsText: string
      workersWorking?: number
      workersTotal?: number
      skills?: string[]
      startedAt: number
      updatedAt: number
      endedAt: number
    }
    let runs: SessionLiveEntry[] = []
    try {
      const st = await $.fs.stat(outPath)
      if (st.kind === 'file' && st.size > 0 && st.size <= 512000) {
        const parsed = JSON.parse(await $.fs.read(outPath)) as { runs?: SessionLiveEntry[] }
        if (Array.isArray(parsed.runs)) runs = parsed.runs
      }
    } catch {
      // first write or ENOENT
    }
    const kept = runs.filter(r => {
      if (!r || !r.id || r.id === sessionRunId) return false
      if (r.status === 'running') return now - (r.updatedAt || r.startedAt || 0) < 90000
      return now - (r.endedAt || r.updatedAt || 0) < 120000
    })
    if (isWorking || isProblem || isVictory) {
      const tierLabel =
        tier === 'haiku' ? 'Claude Haiku' : tier === 'sonnet' ? 'Claude Sonnet' : tier === 'opus' ? 'Claude Opus' : tier === 'fable' ? 'Claude Fable' : 'Claude Code'
      kept.push({
        id: sessionRunId,
        source: 'session',
        tool: 'claude-code',
        model: tierLabel,
        label: short(oneLine(p.project || lastFinal?.title || 'Claude Code'), 54),
        action: short(
          oneLine(
            isWorking
              ? curStep?.content || a.lastAction || 'Working in Claude Code'
              : isProblem
                ? bad?.title || 'Stopped on a problem'
                : lastFinal?.summary || 'Finished',
          ),
          92,
        ),
        status: isProblem ? 'error' : isWorking ? 'running' : 'done',
        pct: isWorking ? m.pct : isProblem ? m.pct : 100,
        doneSteps: m.done,
        totalSteps: m.total,
        stepsText: m.total ? `${m.done}/${m.total}` : '',
        workersWorking,
        workersTotal,
        skills: skList.slice(0, 4),
        startedAt: a.turnAt || lastFinal?.startedAt || now,
        updatedAt: now,
        endedAt: isWorking ? 0 : lastFinal?.finishedAt || now,
      })
    }
    await $.fs.write(outPath, JSON.stringify({ updatedAt: now, runs: kept.slice(-8) }, null, 2))
  } catch {
    // non-fatal live telemetry write
  }
}

async function refreshStatus($: EngineInterface): Promise<void> {
  const p = await read($, plan)
  const a = await read($, activity)
  const bad = await read($, issue)
  const m = measure(p, a, Date.now())
  const { isBig } = bigProblem(a, bad, Date.now())
  const state = isBig && bad ? `problem: ${bad.title}` : a.isWorking ? `working: ${a.lastAction || 'thinking'}` : 'idle'
  $.ui.status([m.total ? `${m.done}/${m.total}` : '', state].filter(Boolean).join(' · '))
  await flushClaudeSessionLive($)
}

// isTeam: helper agents or a workflow work in the background → a blue bar (blue to violet in Ultracode).
function barSvg(pct: number, isBad: boolean, isWorking: boolean, isUltra = false, isTeam = false, w = 320, h = 18, colors?: readonly [string, string]): string {
  const fill = Math.max(pct > 0 ? h : 0, Math.round((pct / 100) * w))
  const c1 = isBad ? RED : colors ? colors[0] : isTeam ? BLUE : isUltra ? '#9B5CFF' : GREEN
  const c2 = isBad ? RED_HI : colors ? colors[1] : isTeam ? (isUltra ? '#A855F7' : BLUE_HI) : isUltra ? '#FFC94A' : GREEN_HI
  const sparks =
    isUltra && !isBad && fill > 0
      ? [0, 0.3, 0.6, 0.9]
          .map(
            b =>
              `<rect y="${h / 2 - 1.5}" width="3" height="3" fill="#FFFFFF" opacity="0" clip-path="url(#c)"><animate attributeName="x" from="0" to="${fill}" dur="1.2s" begin="${b}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;0" dur="1.2s" begin="${b}s" repeatCount="indefinite"/></rect>`,
          )
          .join('')
      : ''
  const shimmer =
    (isWorking && !isBad && fill > 0
      ? `<rect x="-60" y="0" width="60" height="${h}" fill="url(#s)" clip-path="url(#c)"><animate attributeName="x" from="-60" to="${fill}" dur="${isUltra ? 0.7 : 1.6}s" repeatCount="indefinite"/></rect>`
      : '') + sparks
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none">` +
    `<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>` +
    `<linearGradient id="s" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<clipPath id="c"><rect width="${fill}" height="${h}" rx="${h / 2}"/></clipPath></defs>` +
    `<rect width="${w}" height="${h}" rx="${h / 2}" fill="#888" fill-opacity=".25"/>` +
    (fill > 0 ? `<rect width="${fill}" height="${h}" rx="${h / 2}" fill="url(#g)"/>` : '') +
    shimmer +
    `</svg>`
  )
}

// Places a new live card in the conversation, closing the one before as a step line.
async function placeLive($: EngineInterface, turnId: string, index: number, now: number, closeAs?: Partial<Row>): Promise<void> {
  const id = `run-${turnId}-${index}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
  await update($, rows, list => {
    const closed = list.map(r => (r.state === 'live' ? { ...r, ...closeAs, took: now - r.startedAt } : r))
    if (closed.some(r => r.id === id)) return closed
    return [
      ...closed,
      { id, turnId, state: 'live' as const, title: '', startedAt: now, took: 0, outcome: '' as const, done: 0, total: 0, hiccups: 0 },
    ].slice(-80)
  })
  // No card inside the chat any more (7 Nov 2026): the rows only feed the band.
}

// Notes what the app did with the in-chat card, in ~/.claude/progress-tracker-debug.json.
async function noteDebug($: EngineInterface, info: Record<string, unknown>): Promise<void> {
  try {
    const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME'))
    if (home) await $.fs.write(`${home}/.claude/progress-tracker-debug.json`, JSON.stringify({ at: new Date().toISOString(), ...info }))
  } catch {
    // debugging only
  }
}

// Steps in plan order with a plain summary, notes and problems; then pictures and renders.
async function drawDetails($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], p: Plan, now: number, full = false, showOutputs = true) {
  const { Box, Text, Button } = $.ui.resolve(e)
  const list = (await allLogs($)).filter(x => x.kind !== 'internal' && !x.agent)
  const pics = await read($, pictures)
  const jobs = await read($, renders)
  // What the task made comes first: files, then pictures and renders, then the step logs.
  const outs = await read($, outputs)
  const picsLeft = pics.filter(x => !outs.some(o => pathKey(o.path) === pathKey(x)))
  const steps = p.steps.length ? p.steps : [{ content: '', status: 'in_progress' as const }]
  const activeFilter = await read($, actionFilter)
  const actionItems = list.filter(x => x.kind !== 'note' && x.kind !== 'step')
  const filteredActions = activeFilter === 'all' ? actionItems : actionItems.filter(x => filterCategoryOf(x) === activeFilter)
  const filterDefs: { id: ActionFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: actionItems.length },
    { id: 'code', label: 'Code', count: actionItems.filter(x => filterCategoryOf(x) === 'code').length },
    { id: 'terminal', label: 'Terminal', count: actionItems.filter(x => filterCategoryOf(x) === 'terminal').length },
    { id: 'search', label: 'Search/Web', count: actionItems.filter(x => filterCategoryOf(x) === 'search').length },
    { id: 'agents', label: 'Agents', count: actionItems.filter(x => filterCategoryOf(x) === 'agents').length },
    { id: 'mcp', label: 'MCP', count: actionItems.filter(x => filterCategoryOf(x) === 'mcp').length },
  ]
  return (
    <Box flexDirection="column">
      {showOutputs && (outs.length || picsLeft.length) ? await drawOutputs($, e, outs, picsLeft) : null}
      {jobs.length ? (
        <Box flexDirection="column">
          <Text size="heading" bold wrap="truncate-end">{T(`Renders`)}</Text>
          {jobs.slice(0, 3).map(r => (
            <Text size="heading" weight="regular" color={r.status === 'failed' ? 'error' : undefined} dimColor={r.status === 'done'} wrap="truncate-end">{oneLine(T(`${r.status === 'running' ? '●' : r.status === 'done' ? '✔' : '✖'} ${r.label}${`  ${ago((r.endedAt || now) - r.startedAt)}`}${r.total > 0 ? ` · ${r.done}/${r.total}` : ''}`))}</Text>
          ))}
        </Box>
      ) : null}
      {p.steps.length > 1 ? <Text size="heading" bold wrap="truncate-end">{T(`Plan`)}</Text> : null}
      {steps.map((step, stepIdx) => {
        const entries = list.filter(x => x.step === step.content)
        const work = entries.filter(x => x.kind !== 'note' && x.kind !== 'step')
        const notes = entries.filter(x => x.kind === 'note').slice(-2)
        const errors = work.filter(x => x.state === 'error')
        const first = entries[0]?.at
        const last = step.status === 'in_progress' ? now : entries[entries.length - 1]?.at
        const took = first && last ? ago(last - first) : ''
        const icon = step.status === 'completed' ? '✔' : step.status === 'in_progress' ? '▶' : '○'
        return (
          <Box flexDirection="column">
            <Text
              size="heading"
              bold={step.status === 'in_progress'}
              color={step.status === 'in_progress' ? '#F59E0B' : step.status === 'completed' ? 'success' : undefined}
              dimColor={step.status === 'pending'}
              wrap="truncate-end"
            >
              {icon} {p.steps.length > 1 ? `${String(stepIdx + 1).padStart(2, ' ')}. ` : ''}{step.content || 'This request'}
              {took ? <Text size="heading" weight="regular" dimColor>{T(`  ${took}`)}</Text> : null}
            </Text>
            {/* Only the current step keeps its activity lines: finished and future steps stay one line each. */}
            {work.length && (full || step.status === 'in_progress') ? <Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(`      ${summarize(work)}.`)}</Text> : null}
            {(full || step.status === 'in_progress' ? notes : []).map(n => (
              <Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(`      → ${short(oneLine(firstSentence(n.detail)), 96)}`)}</Text>
            ))}
            {errors.length ? (
              <Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(`   ${errors.length === 1 ? '1 hiccup' : `${errors.length} hiccups`}: ${short(oneLine(errors[errors.length - 1]!.detail || errors[errors.length - 1]!.action), 90)}`)}</Text>
            ) : null}
          </Box>
        )
      })}
      {actionItems.length ? (
        <Box flexDirection="column">
          <Box flexDirection="row" gap={1} alignItems="center">
            {filterDefs
              .filter(f => f.id === 'all' || f.count > 0)
              .map(f => (
                <Button
                  key={`filter-${f.id}`}
                  plain
                  label={`${activeFilter === f.id ? '● ' : ''}${T(f.label)} (${f.count})`}
                  onPress={() => void update($, actionFilter, () => f.id)}
                />
              ))}
          </Box>
          {filteredActions.slice(activeFilter === 'all' ? -4 : -6).map(x => {
            const icon = actionIcon(x)
            const mark = x.state === 'running' ? '●' : x.state === 'error' ? '⚠' : '✔'
            return (
              <Text size="footnote" dimColor={x.state === 'ok'} wrap="truncate-end">
                {oneLine(`   ${icon} ${mark} [${filterCategoryOf(x).toUpperCase()}] ${T(x.action)}${x.detail ? ` · ${short(x.detail, 60)}` : ''} · ${T(ago(now - x.at))}`)}
              </Text>
            )
          })}
        </Box>
      ) : null}
      <Box flexDirection="row" justifyContent="flex-end">
        <Button
          key="close-details-bottom"
          plain
          label={T(showOutputs ? '▴ Hide details' : '▴ Hide review')}
          onPress={() => {
            void update($, expanded, () => false)
            void update($, reviewOpen, () => false)
          }}
        />
      </Box>
    </Box>
  )
}

// How far the output says the job is: the last "N/M", "N of M", "frame N" or "N%".
function parseProgress(text: string): { done?: number; total?: number; line: string } {
  const tail = text.slice(-4000)
  const lines = tail.split(/[\r\n]+/).map(x => x.trim()).filter(Boolean)
  const line = short(lines[lines.length - 1] ?? '', 90)
  let best: { done?: number; total?: number } = {}
  for (const m of tail.matchAll(/(\d+)\s*(?:\/|of)\s*(\d+)/gi)) {
    const a = Number(m[1])
    const b = Number(m[2])
    if (b > 0 && a <= b && b < 10000000) best = { done: a, total: b }
  }
  if (best.total === undefined) {
    for (const m of tail.matchAll(/(\d{1,3}(?:\.\d+)?)\s?%/g)) {
      const v = Number(m[1])
      if (v <= 100) best = { done: Math.round(v), total: 100 }
    }
  }
  if (best.total === undefined) {
    // ffmpeg: "Duration: 00:01:20.00" once at the start, then "time=00:00:42.10" (or -progress out_time=)
    const secs = (h: string, m: string, x: string) => Number(h) * 3600 + Number(m) * 60 + Number(x)
    const d = text.slice(0, 20000).match(/Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/)
    const ts = [...tail.matchAll(/(?:out_)?time=\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g)]
    const t = ts[ts.length - 1]
    if (d && t) {
      const total = secs(d[1]!, d[2]!, d[3]!)
      if (total > 0) best = { done: Math.min(100, Math.round((secs(t[1]!, t[2]!, t[3]!) / total) * 100)), total: 100 }
    }
  }
  if (best.total === undefined) {
    for (const m of tail.matchAll(/frame[=:\s]+(\d+)/gi)) best = { done: Number(m[1]) }
  }
  return { ...best, line }
}

function renderTokens(label: string): string[] {
  const stop = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'run', 'running', 'frames', 'frame', 'full'])
  return label
    .toLowerCase()
    .replace(/[,()[\]]/g, '')
    .split(/[^a-z0-9#]+/)
    .filter(t => t.length >= 2 && !stop.has(t))
}

function isSameBgRender(r: Render, j: BgJob, singlePair = false): boolean {
  if (j.kind === 'workflow' || isServer(j)) return false
  if (r.linkedBgId && r.linkedBgId === j.id) return true
  if (r.logPath && j.outputPath && pathKey(r.logPath) === pathKey(j.outputPath)) return true
  if (r.total > 0 && j.total && r.total === j.total) return true
  const rt = new Set(renderTokens(r.label))
  const shared = renderTokens(j.label).filter(t => rt.has(t)).length
  if (shared >= 2) return true
  if (singlePair && r.done === 0 && Math.abs(r.startedAt - j.startedAt) < 180000) return true
  return false
}

// Reads the output of every background job (and of renders with a log) to move their bars live.
let polling = false
async function pollLive($: EngineInterface): Promise<void> {
  if (polling) return
  polling = true
  try {
    const now = Date.now()
    const jobs = await read($, bgJobs)
    const finishedBgIds = new Set<string>()
    for (const j of jobs) {
      if (j.target) {
        try {
          const ts = await $.fs.stat(j.target)
          if (ts.kind === 'file' && ts.mtimeMs >= j.startedAt - 2000 && ts.size !== j.targetSize)
            await update($, bgJobs, list => list.map(x => (x.id === j.id ? { ...x, targetSize: ts.size, targetGrewAt: Date.now() } : x)))
        } catch {
          // not written yet
        }
      }
      if (!j.outputPath) continue
      try {
        const st = await $.fs.stat(j.outputPath)
        if (st.kind !== 'file' || st.size > 8000000) continue
        const rawText = st.mtimeMs > (j.lastOutputAt ?? 0) ? await $.fs.read(j.outputPath) : ''
        if (rawText) {
          // The job has ended though its notice was missed (it came while Claude was mid-turn): drop it,
          // and say so when it failed (Rémy 2026-11-12).
          const exit = rawText.slice(-300).match(/\[exited with code (\d+)\]\s*$/)
          if (exit) {
            finishedBgIds.add(j.id)
            await update($, bgJobs, list => list.filter(x => x.id !== j.id))
            if (exit[1] !== '0') void toastT($, `✖ ${short(j.label, 60)} failed (code ${exit[1]})`)
            continue
          }
          const got = parseProgress(rawText)
          const agy = j.kind === 'antigravity' ? parseAgy(rawText) : undefined
          await update($, bgJobs, list =>
            list.map(x =>
              x.id === j.id
                ? {
                    ...x,
                    done: got.done ?? x.done,
                    total: got.total ?? x.total,
                    lastLine: got.line || x.lastLine,
                    lastOutputAt: st.mtimeMs,
                    ...(agy
                      ? {
                          agyActions: agy.actions,
                          agyActionsAt: agy.actions !== x.agyActions || !x.agyActionsAt ? Date.now() : x.agyActionsAt,
                          agyStep: agy.step,
                          agyNow: agy.now,
                          agyRecent: agy.recent,
                          ...(agy.total ? { done: agy.k, total: agy.total } : {}),
                        }
                      : {}),
                  }
                : x,
            ),
          )
          if (!isServer(j) && TERMINAL_LOG_RE.test(rawText.slice(-4000)) && now - st.mtimeMs >= 8000) {
            finishedBgIds.add(j.id)
          }
        } else if (!isServer(j) && j.lastOutputAt && now - j.lastOutputAt >= 10000) {
          const doneComplete = (j.total ?? 0) > 0 && (j.done ?? 0) >= (j.total ?? 0)
          const lineComplete = !!j.lastLine && TERMINAL_LOG_RE.test(j.lastLine)
          if (doneComplete || lineComplete) finishedBgIds.add(j.id)
        }
      } catch {
        // not readable yet
      }
    }
    if (finishedBgIds.size > 0) {
      await update($, bgJobs, list => list.filter(x => !finishedBgIds.has(x.id)))
      await update($, renders, list =>
        list.map(r =>
          r.status === 'running' && jobs.some(j => finishedBgIds.has(j.id) && isSameBgRender(r, j, jobs.length === 1))
            ? { ...r, done: r.total > 0 ? r.total : r.done, status: 'done' as const, endedAt: now }
            : r,
        ),
      )
    }
    const liveJobs = await read($, bgJobs)
    const rs = await read($, renders)
    const runningRenders = rs.filter(x => x.status === 'running')
    for (const r of runningRenders) {
      if (r.logPath) {
        try {
          const st = await $.fs.stat(r.logPath)
          if (st.kind === 'file' && st.size <= 8000000) {
            const rawText = await $.fs.read(r.logPath)
            const got = parseProgress(rawText)
            const doneLog = TERMINAL_LOG_RE.test(rawText.slice(-4000)) && now - st.mtimeMs >= 8000
            if (got.done !== undefined || doneLog) {
              await update($, renders, list =>
                list.map(x =>
                  x.id === r.id
                    ? {
                        ...x,
                        done: doneLog && (got.total ?? x.total) > 0 ? (got.total ?? x.total) : (got.done ?? x.done),
                        total: got.total ?? x.total,
                        ...(doneLog ? { status: 'done' as const, endedAt: now } : {}),
                      }
                    : x,
                ),
              )
            }
          }
        } catch {
          // not readable yet
        }
      }
      const match = liveJobs.find(j => isSameBgRender(r, j, runningRenders.length === 1 && liveJobs.filter(x => !isServer(x) && x.kind === 'job').length === 1))
      if (match && ((match.done ?? 0) > r.done || ((match.total ?? 0) > 0 && r.total === 0) || r.linkedBgId !== match.id)) {
        await update($, renders, list =>
          list.map(x =>
            x.id === r.id
              ? {
                  ...x,
                  linkedBgId: match.id,
                  done: Math.max(x.done, match.done ?? 0),
                  total: x.total || (match.total ?? 0),
                }
              : x,
          ),
        )
      }
    }
    // Antigravity polling disabled in Claude Progress Tracker (never run Antigravity + Claude together)
    const extSources: { source: 'bridge' | 'ide'; path: string }[] = []
    type RawExtRun = {
      id?: string
      tool?: string
      model?: string
      mode?: string
      label?: string
      action?: string
      status?: string
      pct?: number
      subagentsWorking?: number
      subagentsTotal?: number
      skills?: string[]
      contextTokens?: number
      startedAt?: number
      endedAt?: number
      updatedAt?: number
      convId?: string
      monitorPath?: string
      outputPath?: string
    }
    const fetched: { source: 'bridge' | 'ide'; runs: RawExtRun[] }[] = []
    for (const src of extSources) {
      if (!src.path || src.path === 'off') continue
      try {
        const st = await $.fs.stat(src.path)
        if (st.kind === 'file' && st.size > 0 && st.size <= 512000 && now - st.mtimeMs < 10 * 60 * 1000) {
          const parsed = JSON.parse(await $.fs.read(src.path)) as { runs?: RawExtRun[] }
          fetched.push({ source: src.source, runs: Array.isArray(parsed.runs) ? parsed.runs : [] })
        }
      } catch {
        // telemetry file absent or mid-write
      }
    }
    const curTrackedAgy = await read($, agyRuns)
    if (fetched.length || curTrackedAgy.some(r => r.status === 'running')) {
      await update($, agyRuns, list => {
        const next = [...list]
        for (const src of fetched) {
          const matchedIds = new Set<string>()
          for (const ext of src.runs) {
            if (!ext?.id) continue
            const extTool = ext.tool || (src.source === 'ide' ? 'antigravity-ide' : 'ask_gemini')
            const extStarted = ext.startedAt || now
            const isFreshRunning = ext.status === 'running' && now - (ext.updatedAt || extStarted) < 90000
            const extStatus: AgyRun['status'] =
              ext.status === 'running' ? (isFreshRunning ? 'running' : 'done') : ext.status === 'error' || ext.status === 'failed' ? 'failed' : 'done'
            const idx = next.findIndex(
              r =>
                r.id === `ext:${ext.id}` ||
                r.id === ext.id ||
                (r.status === 'running' &&
                  Math.abs(r.startedAt - extStarted) < 12000 &&
                  (r.tool === extTool || extTool.includes(r.tool) || r.tool.includes(extTool))) ||
                (ext.convId && r.convId && r.convId === ext.convId),
            )
            const extPct = typeof ext.pct === 'number' && Number.isFinite(ext.pct) ? Math.max(0, Math.min(100, Math.round(ext.pct))) : undefined
            if (idx >= 0) {
              const cur = next[idx]!
              next[idx] = {
                ...cur,
                model: ext.model || cur.model,
                mode: ext.mode || cur.mode,
                label: ext.label || cur.label,
                action: ext.action || cur.action,
                updatedAt: ext.updatedAt || now,
                convId: ext.convId || cur.convId,
                monitorPath: ext.monitorPath || cur.monitorPath,
                outputPath: ext.outputPath || cur.outputPath,
                pct: extPct !== undefined ? extPct : cur.pct,
                subagentsWorking: typeof ext.subagentsWorking === 'number' ? ext.subagentsWorking : cur.subagentsWorking,
                subagentsTotal: typeof ext.subagentsTotal === 'number' ? ext.subagentsTotal : cur.subagentsTotal,
                skills: Array.isArray(ext.skills) ? ext.skills.slice(0, 4) : cur.skills,
                contextTokens: typeof ext.contextTokens === 'number' ? ext.contextTokens : cur.contextTokens,
                ...(cur.status === 'running' && extStatus !== 'running'
                  ? { status: extStatus, endedAt: ext.endedAt || now }
                  : cur.id.startsWith('ext:')
                    ? { status: extStatus, endedAt: extStatus === 'running' ? 0 : ext.endedAt || cur.endedAt || now }
                    : {}),
              }
              matchedIds.add(next[idx]!.id)
            } else if (extStatus === 'running' || (ext.endedAt && now - ext.endedAt < AGY_VICTORY_MS)) {
              const adoptedId = `ext:${ext.id}`
              next.push({
                id: adoptedId,
                tool: extTool,
                model: ext.model || (src.source === 'ide' ? 'Antigravity IDE' : 'gemini-4-carbon-medium'),
                mode: ext.mode || '',
                label: short(oneLine(ext.label || 'Antigravity'), 52),
                action: oneLine(ext.action || (extStatus === 'running' ? 'Working in Antigravity' : 'Done')),
                startedAt: extStarted,
                updatedAt: ext.updatedAt || now,
                endedAt: extStatus === 'running' ? 0 : ext.endedAt || now,
                status: extStatus,
                pct: extPct,
                subagentsWorking: typeof ext.subagentsWorking === 'number' ? ext.subagentsWorking : 0,
                subagentsTotal: typeof ext.subagentsTotal === 'number' ? ext.subagentsTotal : 0,
                skills: Array.isArray(ext.skills) ? ext.skills.slice(0, 4) : [],
                contextTokens: typeof ext.contextTokens === 'number' ? ext.contextTokens : 0,
                convId: ext.convId,
                monitorPath: ext.monitorPath,
                outputPath: ext.outputPath,
                externalSource: src.source,
              })
              matchedIds.add(adoptedId)
            }
          }
          // Any previously adopted external run from this source no longer in active list is finished.
          for (const item of next) {
            if (item.externalSource === src.source && item.status === 'running' && !matchedIds.has(item.id)) {
              item.status = 'done'
              item.endedAt = item.endedAt || now
              item.pct = 100
            }
          }
        }
        return next.filter(r => r.status === 'running' || now - (r.endedAt || r.startedAt) < AGY_VICTORY_MS + 5000).slice(-12)
      })
    }
  } finally {
    polling = false
  }
}

// The helpers a workflow started (they begin after its launch).
function workflowAgents(j: BgJob, helpers: AgentRow[]): AgentRow[] {
  return helpers.filter(a => a.startedAt >= j.startedAt - 15000)
}

// What a running workflow is doing, in one or two short sentences:
// its phase and agents at work, then what the newest agent is doing right now.
function workflowDetail(j: BgJob, helpers: AgentRow[], now = Date.now()): string {
  const mine = workflowAgents(j, helpers)
  const running = mine.filter(a => a.status === 'running').sort((x, y) => y.lastAt - x.lastAt)
  const done = mine.length - running.length
  if (!mine.length) return now - j.startedAt < 90000 ? 'Starting its agents.' : 'Its agents are at work; their details were not followed (started before this card).'
  const newest = running[0]
  const phase = (j.phases ?? []).find(ph => running.some(a => a.label.toLowerCase().includes(ph.toLowerCase())))
  const names = running.slice(0, 3).map(a => a.label).join(', ') + (running.length > 3 ? ` +${running.length - 3}` : '')
  const first = running.length
    ? `${phase ? `${phase}: ` : ''}${running.length} agent${running.length > 1 ? 's' : ''} working on ${names}${done ? `, ${done} done` : ''}.`
    : `All ${done} agents done, finishing up.`
  const doing = newest ? [newest.lastAction, newest.lastDetail].filter(Boolean).join(': ') : ''
  const second = newest && doing && doing !== 'starting' ? ` Now ${newest.label} is ${short(doing, 70)}.` : ''
  return short(first + second, 200)
}

// A background job older than this is assumed gone (its notice was missed).
const BG_MAX_MS = 3 * 3600000

// Task ids a background-task notice reports as ended.
function endedTaskIds(text: string): string[] {
  const ids: string[] = []
  for (const m of text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)) {
    const body = m[1] ?? ''
    const id = body.match(/<task-id>\s*([^<\s]+)\s*<\/task-id>/)?.[1]
    const status = body.match(/<status>\s*([^<\s]+)\s*<\/status>/)?.[1] ?? 'completed'
    if (id && status !== 'running') ids.push(id)
  }
  return ids
}

async function clearEnded($: EngineInterface, text: string): Promise<void> {
  const ids = endedTaskIds(text)
  if (!ids.length) return
  const now = Date.now()
  const currentJobs = await read($, bgJobs)
  const ended = currentJobs.filter(j => ids.includes(j.id) && !isServer(j) && j.kind === 'job' && !j.endsAt && now - j.startedAt > 15000)
  if (ended.length) await update($, jobHistory, h => [...h, ...ended.map(j => ({ key: jobKey(j.label), ms: now - j.startedAt }))].slice(-60))
  const removedJobs = currentJobs.filter(j => ids.includes(j.id))
  await update($, bgJobs, list => list.filter(j => !ids.includes(j.id)))
  if (removedJobs.length) {
    await update($, renders, list =>
      list.map(r =>
        r.status === 'running' && removedJobs.some(j => isSameBgRender(r, j, currentJobs.length === 1))
          ? { ...r, done: r.total > 0 ? r.total : r.done, status: 'done' as const, endedAt: now }
          : r,
      ),
    )
  }
}

// What still runs after the reply: background jobs, running helpers and renders, a planned check-back.
async function backgroundNow($: EngineInterface, now: number) {
  const jobs = (await read($, bgJobs)).filter(j => now - j.startedAt < BG_MAX_MS)
  const helpers = (await read($, agents)).filter(a => a.status === 'running' && now - a.lastAt < BG_MAX_MS)
  const rawRenders = (await read($, renders)).filter(r => r.status === 'running' && now - r.startedAt < BG_MAX_MS)
  const plainJobs = jobs.filter(j => !isServer(j) && j.kind === 'job')
  const syncedRenders = rawRenders.map(r => {
    const m = plainJobs.find(j => isSameBgRender(r, j, rawRenders.length === 1 && plainJobs.length === 1))
    return m
      ? { ...r, linkedBgId: m.id, done: Math.max(r.done, m.done ?? 0), total: r.total || (m.total ?? 0) }
      : r
  })
  // Drop duplicate manual render entries that point to an active bgJob so we never render (+1 more) or 0% + 1200/1755 twice.
  const dedupedRenders = syncedRenders.filter(r => !plainJobs.some(j => isSameBgRender(r, j, rawRenders.length === 1 && plainJobs.length === 1)))
  const syncedJobs = jobs.map(j => {
    const mr = syncedRenders.find(r => isSameBgRender(r, j, rawRenders.length === 1 && plainJobs.length === 1))
    return mr ? { ...j, done: Math.max(j.done ?? 0, mr.done), total: j.total || (mr.total > 0 ? mr.total : undefined) } : j
  })
  const wake = await read($, wakeAt)
  return { jobs: syncedJobs, helpers, renders: dedupedRenders, wake: wake > now ? wake : 0, any: syncedJobs.length + helpers.length + dedupedRenders.length > 0 || wake > now }
}

// The card's text cannot be selected: Copy buttons put it on the clipboard instead.
async function copyText($: EngineInterface, text: string, surface: Parameters<EngineInterface['ui']['copy']>[0]['surface'], what: string): Promise<void> {
  try {
    const r = await $.ui.copy({ text, surface })
    void toastT($, (r as { isCopied?: boolean }).isCopied === false ? `Couldn't copy the ${what}` : `Copied the ${what}`)
  } catch {
    void toastT($, `Couldn't copy the ${what}`)
  }
}

// A toast in the user's language.
async function toastT($: EngineInterface, text: string): Promise<void> {
  await $.ui.toast(T(text))
}

// The card follows the language the user writes in.
async function useLang($: EngineInterface): Promise<void> {
  const l = await read($, lang)
  setLang(l === 'fr' || l === 'ja' ? (l as Lang) : 'en')
}

// One spelling per file: C:/x/a.png and C:\x\A.png are the same picture.
function pathKey(path: string): string {
  return path.trim().replace(/\\/g, '/').toLowerCase()
}

function mergePaths(fresh: string[], list: string[]): string[] {
  const seen = new Set<string>()
  return [...fresh, ...list].filter(x => {
    const k = pathKey(x)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

// Files a task can make: renders, images, sound, documents.
const OUT_EXT = 'mp4|mov|mkv|webm|avi|wav|mp3|m4a|flac|ogg|png|jpe?g|webp|gif|svg|psd|pdf|docx|pptx|xlsx|md|txt|srt|ass|vtt|csv|html|json|prproj|aep|blend'
const OUT_RE = new RegExp(`[A-Za-z]:[\\\\/][^"'\\n|<>*?]+?\\.(?:${OUT_EXT})(?![\\w])|\\/[^"'\\s|<>*?]+?\\.(?:${OUT_EXT})(?![\\w])`, 'gi')
// Working files nobody asked for: temp, scratch, caches, Claude's own config.
const SCRATCH_RE = /[\\/](?:temp|tmp|scratchpad|node_modules|\.git|__pycache__|cache)[\\/]|[\\/]\.claude[\\/](?:projects|plugins|dev-mods|debug)[\\/]|progress-tracker-[\w-]+\.(?:json|log)$/i

function outputKind(path: string): Output['kind'] {
  const ext = (path.split('.').pop() ?? '').toLowerCase()
  if (/^(mp4|mov|mkv|webm|avi|prproj|aep|blend)$/.test(ext)) return 'video'
  if (/^(png|jpe?g|webp|gif|svg|psd)$/.test(ext)) return 'image'
  if (/^(wav|mp3|m4a|flac|ogg)$/.test(ext)) return 'audio'
  if (/^(pdf|docx|pptx|xlsx|md|txt|srt|ass|vtt|csv|html)$/.test(ext)) return 'doc'
  return 'file'
}

const KIND_ICON: Record<Output['kind'], string> = { video: '🎬', image: '🖼', audio: '🔊', doc: '📄', file: '📦' }
const KIND_NAME: Record<Output['kind'], [string, string]> = {
  video: ['video', 'videos'],
  image: ['image', 'images'],
  audio: ['sound', 'sounds'],
  doc: ['document', 'documents'],
  file: ['file', 'files'],
}

// Keeps the paths that are real files written since `since` (0: any time) as outputs of this task.
async function noteOutputs($: EngineInterface, paths: string[], since: number, desc: string, how: Output['how']): Promise<void> {
  const found: Output[] = []
  for (const raw of mergePaths(paths.map(x => x.trim()).filter(Boolean), []).slice(0, 12)) {
    if (SCRATCH_RE.test(raw)) continue
    try {
      const st = await $.fs.stat(raw)
      if (st.kind !== 'file' || (since && st.mtimeMs < since - 2000)) continue
      found.push({ path: raw, kind: outputKind(raw), desc: short(desc, 120), at: Date.now(), how })
    } catch {
      // not there: not an output
    }
  }
  if (!found.length) return
  await update($, outputs, list => {
    const next = [...list]
    for (const f of found) {
      const i = next.findIndex(x => pathKey(x.path) === pathKey(f.path))
      if (i < 0) next.push(f)
      else next[i] = { ...next[i]!, how: next[i]!.how === 'made' ? 'made' : f.how, at: f.at }
    }
    return next.slice(-60)
  })
}

let liveNotes: LogEntry[] = []

async function allLogs($: EngineInterface): Promise<LogEntry[]> {
  const base = await read($, log)
  if (!liveNotes.length) return base
  const seen = new Set(base.map(x => x.id))
  return [...base, ...liveNotes.filter(x => !seen.has(x.id))].slice(-300)
}

// A new chat or a new request starts clean: no old actions, renders, pictures or helpers.
// The card title: the task, else what Claude is doing right now (never a generic line when anything is known).
async function titleNow($: EngineInterface, p: Plan): Promise<string> {
  if (p.project) return p.project
  const cur = p.steps.find(s => s.status === 'in_progress')?.content
  if (cur) return cur
  const said = [...(await allLogs($))].reverse().find(x => x.kind === 'note' && !x.agent)?.detail
  if (said) return firstSentence(said)
  if (p.note) return p.note
  const job = (await read($, renders)).find(r => r.status !== 'done' && r.status !== 'failed')?.label
  if (job) return `Rendering ${job}`
  return 'Working on your request'
}

async function resetRequest($: EngineInterface, keepRunningAgy = false): Promise<void> {
  liveNotes = []
  await update($, log, () => [])
  await update($, renders, () => [])
  await update($, pictures, () => [])
  await update($, outputs, () => [])
  await update($, outputsOpen, () => false)
  await update($, outputsAll, () => false)
  await update($, agents, () => [])
  await update($, agyRuns, list => (keepRunningAgy ? list.filter(x => x.status === 'running') : []))
  await update($, agyExpanded, () => false)
  await update($, expanded, () => false)
  await update($, actionFilter, () => 'all')
  await update($, focus, () => '')
  await update($, reviewOpen, () => false)
  await update($, reviewHidden, () => false)
}

async function exists($: EngineInterface, path: string): Promise<boolean> {
  try {
    return (await $.fs.stat(path)).kind === 'file'
  } catch {
    return false
  }
}

function formatTailPath(rawPath: string, maxLen = 58): string {
  const norm = rawPath.trim().replace(/\//g, '\\')
  if (norm.length <= maxLen) return norm
  const parts = norm.split('\\').filter(Boolean)
  if (parts.length <= 2) return `…${norm.slice(-(maxLen - 1))}`
  const tail2 = parts.slice(-2).join('\\')
  const tail3 = parts.slice(-3).join('\\')
  if (tail3.length + 2 <= maxLen) return `…\\${tail3}`
  if (tail2.length + 2 <= maxLen) return `…\\${tail2}`
  const last = parts[parts.length - 1]!
  return last.length + 2 <= maxLen ? `…\\${last}` : `…${last.slice(-(maxLen - 1))}`
}

function fileBadgeInfo(rawPath: string, isDir = false): { badge: string; color: string } {
  if (isDir) return { badge: 'DIR', color: '#FACC15' }
  const ext = (rawPath.split('.').pop() ?? '').toLowerCase()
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

// Opens a picture with the default app (or shows it in its folder), and says so.
async function openPicture($: EngineInterface, path: string, inFolder: boolean): Promise<void> {
  const name = path.split(/[\\/]/).pop() ?? path
  let there = false
  try {
    await $.fs.stat(path)
    there = true
  } catch {
    there = false
  }
  if (!there) {
    const k = pathKey(path)
    await update($, pictures, list => list.filter(x => pathKey(x) !== k))
    await update($, outputs, list => list.filter(x => pathKey(x.path) !== k))
    await update($, keyFiles, list => list.filter(x => pathKey(x.path) !== k))
    void toastT($, `Can't open ${name}: the file is not there any more (removed from the list).`)
    return
  }
  const isWin = /^[A-Za-z]:/.test(path)
  const win = path.replace(/\//g, '\\')
  const argv = isWin ? (inFolder ? ['explorer.exe', `/select,${win}`] : ['explorer.exe', win]) : inFolder ? ['open', '-R', path] : ['open', path]
  try {
    await $.process.run(argv)
    void toastT($, inFolder ? `Showing ${name} in its folder` : `Opening ${name}`)
  } catch (err) {
    void toastT($, `Couldn't open ${name}: ${String(err).slice(0, 120)}`)
  }
}

async function unpinFile($: EngineInterface, target: string): Promise<void> {
  const trimmed = target.trim()
  if (!trimmed) return
  const now = Date.now()
  if (trimmed === '*' || trimmed.toLowerCase() === 'all') {
    await update($, clearedPinsAt, () => now)
    await update($, keyFiles, () => [])
    return
  }
  const tk = pathKey(trimmed)
  const tl = trimmed.toLowerCase()
  const existing = await read($, keyFiles)
  const removed = existing.filter(x => pathKey(x.path) === tk || x.label.toLowerCase() === tl || (x.path.split(/[\\/]/).pop() ?? '').toLowerCase() === tl)
  const keysToTombstone = removed.length ? removed.map(x => pathKey(x.path)) : [tk]
  await update($, unpinned, map => {
    const next = { ...map }
    for (const k of keysToTombstone) next[k] = now
    return next
  })
  await update($, keyFiles, list =>
    list.filter(x => pathKey(x.path) !== tk && x.label.toLowerCase() !== tl && (x.path.split(/[\\/]/).pop() ?? '').toLowerCase() !== tl),
  )
}

// Pins an important file on the card (max 5, newest first); a folder is allowed too.
async function pinFile($: EngineInterface, path: string, label: string): Promise<void> {
  try {
    const st = await $.fs.stat(path)
    const isDir = st.kind !== 'file'
    const name = path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path
    const now = Date.now()
    const pk = pathKey(path)
    await update($, unpinned, map => {
      if (!(pk in map)) return map
      const next = { ...map }
      delete next[pk]
      return next
    })
    const item: KeyFile = { path, label: short(label || name, 60), isDir, at: now }
    await update($, keyFiles, list => [item, ...list.filter(x => pathKey(x.path) !== pk)].slice(0, 5))
  } catch {
    void toastT($, `Can't pin ${path}: not found.`)
  }
}

// The pinned files section, shown under every view of the card.
function drawKeyFiles($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], files: KeyFile[]) {
  const { Box, Text, Button } = $.ui.resolve(e)
  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="row" gap={1} alignItems="center">
        <Text size="heading" weight="bold" dimColor>{T(`Pinned files · ${files.length}`)}</Text>
        {files.length > 1 ? (
          <Button key="kf-clear-all" plain label={T('Clear all')} onPress={() => void unpinFile($, '*')} />
        ) : null}
      </Box>
      {files.map(f => drawFileTile($, e, { path: f.path, kind: f.isDir ? 'dir' : outputKind(f.path), desc: f.label, at: f.at, pinned: true }, Date.now(), () => void unpinFile($, f.path), 'pin'))}
    </Box>
  )
}

function drawAntigravity(
  _engine: EngineInterface,
  _e: Parameters<EngineInterface['ui']['resolve']>[0],
  _runs: AgyRun[],
  _hist: AgyPast[],
  _isExpanded: boolean,
  _now: number,
) {
  // Disabled: Antigravity bar is not shown inside Claude Code (keep Claude workers/agents only)
  return null
}

function drawAntigravityLegacy(
  $: EngineInterface,
  e: Parameters<EngineInterface['ui']['resolve']>[0],
  runs: AgyRun[],
  hist: AgyPast[],
  isExpanded: boolean,
  now: number,
) {
  const visible = runs.filter(r => r.status === 'running' || now - (r.endedAt || r.startedAt) < AGY_VICTORY_MS)
  if (!visible.length) return null
  const running = visible.filter(r => r.status === 'running')
  const primary = running[0] ?? visible[0]!
  const isRunning = primary.status === 'running'
  const isBad = primary.status === 'failed'
  const mood: MascotMood = isBad ? 'tired' : isRunning ? 'run' : 'victory'
  const ran = Math.max(0, (isRunning ? now : primary.endedAt || now) - primary.startedAt)
  const key = `${primary.tool}:${primary.model}`.toLowerCase()
  const samples = hist.filter(h => h.key === key).map(h => h.ms)
  const expectedMs = Math.max(10000, median(samples) || agyDefaultMs(primary.tool, primary.model))
  const pct =
    typeof primary.pct === 'number' && Number.isFinite(primary.pct)
      ? Math.max(0, Math.min(100, Math.round(primary.pct)))
      : isRunning
        ? Math.min(95, Math.max(4, Math.round(95 * (1 - Math.exp(-ran / (expectedMs * 0.55))))))
        : 100
  const estLeftMs = isRunning && expectedMs > ran ? expectedMs - ran : 0
  const timeMeta = isRunning
    ? [ago(ran), estLeftMs >= 5000 ? `~${ago(estLeftMs)} left` : 'almost done', primary.convId ? `chat ${primary.convId.slice(0, 8)}` : ''].filter(Boolean).join(' · ')
    : [`${primary.status === 'failed' ? 'failed' : 'done'} in ${ago(ran)}`, primary.convId ? `chat ${primary.convId.slice(0, 8)}` : ''].filter(Boolean).join(' · ')
  const subMeta =
    primary.subagentsWorking && primary.subagentsWorking > 0
      ? `${primary.subagentsWorking}/${primary.subagentsTotal || primary.subagentsWorking} agents`
      : primary.subagentsTotal && primary.subagentsTotal > 0
        ? `${primary.subagentsTotal} agents`
        : ''
  const skillsMeta = Array.isArray(primary.skills) && primary.skills.length ? primary.skills.slice(0, 2).join(' ') : ''
  const ctxMeta = primary.contextTokens && primary.contextTokens >= 1000 ? `${Math.round(primary.contextTokens / 1000)}k ctx` : ''
  const headerLine = oneLine(
    [
      `✦ Antigravity · ${primary.model}${primary.mode ? ` (${primary.mode})` : ''}`,
      subMeta,
      skillsMeta,
      ctxMeta,
      running.length > 1 ? `+${running.length - 1}` : '',
      short(primary.label, 40),
    ]
      .filter(Boolean)
      .join(' · '),
  )
  const actionLine = oneLine(`↳ ${short(primary.action || (isRunning ? 'Working…' : 'Done'), 78)}`)
  const hasSvg = e.surface !== 'terminal'
  const { Box, Text, Button } = $.ui.resolve(e)
  const mascot = hasSvg ? (
    (() => {
      const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
      return <Svg source={agyMascotSvg(mood)} alt={agyMascotAlt(mood)} width={46} height={30} />
    })()
  ) : (
    <Text size="heading" weight="regular">{T(agyMascotGlyph(mood, Math.floor(now / 1000)))}</Text>
  )
  const bar = hasSvg ? (
    (() => {
      const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
      return <Svg source={agyBarSvg(pct, isBad, isRunning, 260, 12)} alt={`Antigravity ${pct}%`} width={260} height={12} />
    })()
  ) : (
    <Text size="heading" weight="regular">
      <Text size="heading" weight="regular" color={isBad ? 'error' : '#38BDF8'}>{T('█'.repeat(Math.round((pct / 100) * 18)))}</Text>
      <Text size="heading" weight="regular" dimColor>{T('░'.repeat(18 - Math.round((pct / 100) * 18)))}</Text>
    </Text>
  )
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1} alignItems="center">
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Text size="heading" weight="bold" color={isBad ? 'error' : '#38BDF8'} wrap="truncate-end">{T(headerLine)}</Text>
        </Box>
        {visible.length > 1 ? (
          <Box flexDirection="row" gap={1} alignItems="center" flexShrink={0}>
            <Button key="agy-toggle" plain label={T(isExpanded ? 'Hide' : `+${visible.length - 1}`)} onPress={() => void update($, agyExpanded, v => !v)} />
          </Box>
        ) : null}
      </Box>
      <Box flexDirection="row" gap={1} alignItems="center">
        {mascot}
        {bar}
        <Text size="heading" weight="bold" color={isBad ? 'error' : '#38BDF8'} wrap="truncate-end">{T(`${pct}%`)}</Text>
        <Text size="heading" weight="regular" dimColor tabular wrap="truncate-end">{T(timeMeta)}</Text>
      </Box>
      <Text size="heading" weight="regular" color={isBad ? 'error' : undefined} dimColor={!isBad} wrap="truncate-end">{T(actionLine)}</Text>
      {isExpanded
        ? visible.slice(1, 4).map(r => (
            <Text key={`agy-sub-${r.id}`} size="footnote" weight="regular" dimColor wrap="truncate-end">
              {T(`   ${r.status === 'running' ? '●' : r.status === 'failed' ? '✖' : '✔'} ${r.model} · ${short(r.label, 40)} · ${ago((r.endedAt || now) - r.startedAt)}`)}
            </Text>
          ))
        : null}
    </Box>
  )
}

// ── Antigravity background runner (gemini-bg.mjs, Rémy 2026-11-12) ─────────────
// gemini-bg.mjs writes one line per action: "[agy] étape k/N <title> · X actions · <action> · <time>".
const AGY_BG = ['#0D9488', '#22D3EE'] as const
const AGY_STALL_MS = 4 * 60 * 1000
function parseAgy(text: string): { k: number; total: number; step: string; actions: number; now: string; recent: string[] } {
  const rows = text
    .split(/\r?\n/)
    .filter(l => l.startsWith('[agy] '))
    .map(l => {
      const parts = l.slice(6).split(/\s*·\s*/)
      const st = parts[0]?.match(/^étape (\d+)\/(\d+)\s*(.*)$/)
      const body = st ? parts.slice(1) : parts
      return {
        k: st ? Number(st[1]) : 0,
        total: st ? Number(st[2]) : 0,
        step: st ? st[3]!.trim() : '',
        actions: Number(body[0]?.match(/^(\d+)/)?.[1] ?? 0),
        now: body.slice(1, -1).join(' · '),
      }
    })
  const last = rows[rows.length - 1]
  const seen = new Set<string>()
  const recent: string[] = []
  for (const r of [...rows].reverse()) {
    const key = `${r.actions}|${r.now}`
    if (!r.now || r.now === 'écrit' || seen.has(key)) continue
    seen.add(key)
    recent.push(r.now)
    if (recent.length >= 6) break
  }
  return { k: last?.k ?? 0, total: last?.total ?? 0, step: last?.step ?? '', actions: last?.actions ?? 0, now: last?.now ?? '', recent }
}
function agyPct(j: BgJob, now: number): number {
  if (j.total && j.total > 0) return Math.max(2, Math.min(99, Math.round((((j.done ?? 1) - 0.5) / j.total) * 100)))
  return Math.round(90 * (1 - Math.exp(-(now - j.startedAt) / 300000)))
}
function agyNowText(j: BgJob): string {
  if (j.agyNow) return j.agyNow === 'écrit' ? 'writing' : j.agyNow === 'réfléchit' ? 'thinking' : j.agyNow
  return j.lastLine?.startsWith('[gemini-bg]') && !/démarré/.test(j.lastLine) ? short(j.lastLine.slice(12), 90) : 'starting…'
}
function agyDots(j: BgJob): string {
  if (!j.total || j.total < 2 || j.total > 12) return ''
  const k = j.done ?? 1
  return Array.from({ length: j.total }, (_, i) => (i + 1 < k ? '✔' : i + 1 === k ? '●' : '○')).join(' ')
}
function agyStalled(j: BgJob, now: number): number {
  const since = j.agyActionsAt ?? j.startedAt
  return now - since > AGY_STALL_MS ? now - since : 0
}

function drawAgyBgJobs(_$: EngineInterface, _e: Parameters<EngineInterface['ui']['resolve']>[0], _jobs: BgJob[], _open: string, _now: number) {
  return null
}

function drawAgyBgJobsLegacy($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], jobs: BgJob[], open: string, now: number) {
  const { Box, Text, Button } = $.ui.resolve(e)
  const hasSvg = e.surface !== 'terminal'
  return (
    <Box flexDirection="column">
      {jobs.map(j => {
        const pct = agyPct(j, now)
        const stall = agyStalled(j, now)
        const label = short(j.label.replace(/^antigravity\s*:\s*/i, ''), 44)
        const isOpen = open === j.id
        const n = j.agyActions ?? 0
        const mood: MascotMood = stall ? 'tired' : 'run'
        const mascot = hasSvg ? (
          (() => {
            const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
            return <Svg source={agyMascotSvg(mood)} alt={agyMascotAlt(mood)} width={46} height={30} />
          })()
        ) : (
          <Text size="heading" weight="regular">{T(agyMascotGlyph(mood, Math.floor(now / 1000)))}</Text>
        )
        let bar
        if (hasSvg) {
          const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
          bar = <Svg source={barSvg(pct, false, !stall, false, false, 220, 14, AGY_BG)} alt={`Antigravity ${pct}%`} width={220} height={14} />
        } else {
          const f = Math.round((pct / 100) * 16)
          bar = (
            <Text>
              <Text color={AGY_BG[0]}>{T('█'.repeat(f))}</Text>
              <Text dimColor>{T('░'.repeat(16 - f))}</Text>
            </Text>
          )
        }
        const steps = j.total ? `step ${Math.min(j.done ?? 1, j.total)}/${j.total}` : ''
        return (
          <Box key={`agy-bg-${j.id}`} flexDirection="column">
            <Box flexDirection="row" gap={1} alignItems="center">
              {mascot}
              <Text bold color={AGY_BG[0]} wrap="truncate-end">{T('◆ Antigravity')}</Text>
              {bar}
              <Text bold color={AGY_BG[0]} wrap="truncate-end">{T(`${pct}%`)}</Text>
              <Text dimColor wrap="truncate-end">{T([steps, ago(now - j.startedAt)].filter(Boolean).join(' · '))}</Text>
            </Box>
            <Text wrap="truncate-end">{T(oneLine(`   ${label}${agyDots(j) ? `  ${agyDots(j)}` : ''}${j.agyStep ? ` · ${short(j.agyStep, 50)}` : ''}`))}</Text>
            <Box flexDirection="row" gap={1} alignItems="center">
              <Text color={stall ? '#D97706' : undefined} dimColor={!stall} wrap="truncate-end">
                {T(oneLine(stall ? `   ⚠ no new action for ${ago(stall)} · last: ${short(agyNowText(j), 60)}` : `   ↳ ${short(agyNowText(j), 80)}`))}
              </Text>
              {n > 0 ? (
                <Button key={`agy-${j.id}`} plain label={T(`${isOpen ? '▾' : '▸'} ${n} ${n === 1 ? 'action' : 'actions'}`)} onPress={() => void update($, agyOpen, v => (v === j.id ? '' : j.id))} />
              ) : null}
            </Box>
            {isOpen && j.agyRecent?.length ? (
              <Box flexDirection="column">
                {j.agyRecent.map((r, i) => (
                  <Text dimColor={i > 0} wrap="truncate-end">{T(oneLine(`     ${i === 0 ? '●' : '✔'} ${short(r, 90)}`))}</Text>
                ))}
              </Box>
            ) : null}
          </Box>
        )
      })}
    </Box>
  )
}

// The live card: single-line header row above [critter + bar + % + elapsed/ETA], step pills, 1-line status, Antigravity bar, renders, details.
async function drawLive($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0]) {
  const { Box, Text, Button } = $.ui.resolve(e)
  const svg = e.surface === 'terminal' ? null : $.ui.resolve(e)
  const critterOf = (mood: MascotMood, cw: number, ch: number) =>
    svg && 'Svg' in svg ? (
      (() => {
        const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
        return <Svg source={mascotSvg(mood)} alt={mascotAlt(mood)} width={cw} height={ch} />
      })()
    ) : (
      <Text size="heading" weight="regular">{T(mascotGlyph(mood, 0))}</Text>
    )
  await read($, tick)
  const p = await read($, plan)
  const a = await read($, activity)
  const bad = await read($, issue)
  const isOpen = await read($, expanded)
  const now = Date.now()
  const m = measure(p, a, now)
  const big0 = bigProblem(a, bad, now)
  const stalled = big0.stalled
  // Why it is slow (Rémy 2026-11-12): a long job that still moves is amber, not red; only "looks stuck" is red.
  const why = stalled ? await stallWhy($, now) : undefined
  const isBig = big0.isBig && !(stalled && why?.alive && !(bad && (bad.big === true || (a.failStreak ?? 0) >= BIG_STREAK)))
  const tone = isBig ? 'error' : 'success'
  const cur = p.steps.find(s => s.status === 'in_progress')
  const helpers = await read($, agents)
  const focused = await read($, focus)
  const jobsNow = (await read($, renders)).slice(0, 4)
  const runningRenderCount = jobsNow.filter(r => r.status === 'running').length
  const agyNow = await read($, agyRuns)
  const agyBgNow = (await read($, bgJobs)).filter(j => j.kind === 'antigravity' && now - j.startedAt < BG_MAX_MS).slice(0, 3)
  const agyHist = await read($, agyHistory)
  const isAgyExpanded = await read($, agyExpanded)
  const working = helpers.filter(x => x.status === 'running').length
  const isUltra = await read($, ultra)
  const preTurnThinking = !a.isWorking
  const mLive = preTurnThinking ? { total: 0, done: 0, pct: 0, step: 0, eta: '' } : m
  const cleanTitle = oneLine(await titleNow($, p))
  const title = preTurnThinking
    ? 'Thinking through your request'
    : mLive.total
      ? `${short(cleanTitle, 48)} · step ${mLive.step} of ${mLive.total}`
      : short(cleanTitle, 64)
  const allEntries = preTurnThinking ? [] : await allLogs($)
  const outsNow = preTurnThinking ? [] : await read($, outputs)
  const hasSwarm = allEntries.some(x => x.kind === 'swarm' || x.action === 'coordinating the swarm')
  // The steps are drawn as their own block (segmented strip + short list), not as a pill line.
  const stepSummary = ''
  const showSteps = !preTurnThinking && mLive.total > 1
  const telemetry = !preTurnThinking
    ? [
        stepSummary,
        a.calls > 0 ? `🔧 ${a.calls} ${a.calls === 1 ? 'action' : 'actions'}` : '',
        outsNow.length > 0 ? `📦 ${outsNow.length} ${outsNow.length === 1 ? 'file' : 'files'}` : '',
        hasSwarm ? '🐝 Swarm' : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  const liveStepDetail =
    preTurnThinking
      ? 'Planning approach'
      : cur?.content
        ? a.calls > 0 && a.lastAction && a.lastAction !== cur.content && a.lastAction !== 'waiting for you' && a.lastAction !== 'idle'
          ? `${cur.content} · ${a.lastAction}`
          : cur.content
        : a.calls
          ? a.lastAction || 'Analyzing next step'
          : a.lastAction && a.lastAction !== 'waiting for you' && a.lastAction !== 'idle'
            ? a.lastAction
            : 'Getting started'
  const status = stalled
    ? oneLine(why?.text ?? `⚠ No new action for ${ago(now - a.lastAt)}: long job or stuck`)
    : isBig && bad
      ? `✖ ${bad.title} (${a.failStreak ?? 0} times in a row)`
      : oneLine(
          [liveStepDetail, working ? `${working} helper${working > 1 ? 's' : ''} working` : ''].filter(Boolean).join(' · '),
        )
  const said = preTurnThinking ? undefined : [...allEntries].reverse().find(x => x.kind === 'note' && !x.agent)
  const wfLines = (await read($, bgJobs))
    .filter(j => j.kind === 'workflow' && now - j.startedAt < BG_MAX_MS)
    .slice(-2)
    .map(j => oneLine(`🔀 ${short(j.label, 52)} · ${ago(now - j.startedAt)} · ${workflowDetail(j, helpers)}`))
  const hiccupNote = !isBig && (a.hiccups ?? 0) > 0 ? `${a.hiccups === 1 ? '1 hiccup' : `${a.hiccups} hiccups`}, Claude is handling it` : ''

  // A render or job with known progress runs in the background. The big bar always shows the whole task
  // (finished steps); the job only moves the current step forward, never below the steps already done.
  // The job's own % and time left go on its blue line. (Bug 14 Nov: bar showed the job's 0% at step 5/7.)
  const kb = isBig ? undefined : bgKnown(await backgroundNow($, now), now)
  const blue = isUltra ? '#A78BFA' : '#60A5FA'
  const barPct = !kb
    ? mLive.pct
    : mLive.total
      ? Math.max(mLive.pct, Math.min(99, Math.round(((mLive.done + Math.min(0.95, kb.pct / 100)) / mLive.total) * 100)))
      : kb.pct
  const pctText = `${barPct}%`
  const timeMeta = [preTurnThinking ? '' : ago(now - (a.turnAt || now)), mLive.total ? mLive.eta : kb?.left || mLive.eta].filter(Boolean).join(' · ')
  const pctColor = kb && !mLive.total ? blue : isUltra && !isBig ? '#FFC94A' : tone
  const bgLine = kb
    ? `⏳ In the background: ${short(oneLine(kb.label), 50)} · ${kb.guess ? '~' : ''}${kb.pct}%${kb.left && mLive.total && !/^about 0s/.test(kb.left) ? ` · ${kb.left}` : ''}`
    : ''

  let bar
  if (svg && 'Svg' in svg) {
    const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
    bar = <Svg source={barSvg(barPct, isBig, true, isUltra, !!kb && !mLive.total, 320, 18)} alt={`${barPct}% done`} width={320} height={18} />
  } else {
    const width = 24
    const filled = Math.round((barPct / 100) * width)
    bar = (
      <Text size="heading" weight="regular">
        <Text size="heading" weight="regular" color={kb && !mLive.total ? blue : tone}>{T('█'.repeat(filled))}</Text>
        <Text size="heading" weight="regular" dimColor>{T('░'.repeat(width - filled))}</Text>
      </Text>
    )
  }

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1} alignItems="center">
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          {isUltra && !isBig ? <Text size="footnote" weight="bold" color="#C9A2FF" wrap="truncate-end">⚡ ULTRACODE · SUPER MODE</Text> : null}
          <Text size="title" weight="bold" wrap="truncate-end">{T(title)}</Text>
        </Box>
        <Box flexDirection="row" gap={1} alignItems="center" flexShrink={0}>
          {said ? <Button key="copy-live" plain label={T("Copy")} onPress={press => void copyText($, said.detail, press.surface, "latest message")} /> : null}
          <Button key="more" label={T(isOpen ? 'Hide details' : 'Details')} onPress={() => void update($, expanded, v => !v)} />
        </Box>
      </Box>
      <Box flexDirection="row" gap={1} alignItems="center">
        {critterOf(isBig ? 'tired' : isUltra ? 'ultra' : 'run', 56, 36)}
        {bar}
        <Text color={pctColor} size="title" weight="bold" wrap="truncate-end">{T(pctText)}</Text>
        {timeMeta ? <Text size="heading" weight="regular" dimColor tabular wrap="truncate-end">{T(timeMeta)}</Text> : null}
      </Box>
      <Box flexDirection="column">
        {bgLine ? <Text size="heading" weight="regular" color={blue} wrap="truncate-end">{T(bgLine)}</Text> : null}
        <Text size="heading" weight="regular" color={isBig ? 'error' : stalled ? '#D97706' : undefined} dimColor={!isBig && !stalled} wrap="wrap">{T(`${short(status, 220)}`)}</Text>
        {telemetry ? <Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(telemetry)}</Text> : null}
        {hiccupNote ? <Text size="heading" weight="regular" dimColor wrap="truncate-end">{T(hiccupNote)}</Text> : null}
        {wfLines.map(l => <Text size="heading" weight="regular" wrap="truncate-end">{T(l)}</Text>)}
        {said ? <Text size="heading" weight="regular" wrap="wrap">{T(`💬 ${short(oneLine(firstSentence(said.detail)), 260)}`)}</Text> : null}
      </Box>
      {showSteps ? drawStepBlock($, e, p, !isOpen) : null}
      {(await read($, skills)).length ? (
        <Text size="footnote" weight="regular" dimColor wrap="truncate-end">
          {T(`🧩 ${(await read($, skills)).slice(0, 6).join(' · ')}`)}
        </Text>
      ) : null}
      {isBig && bad && !stalled ? <Text size="heading" weight="regular" dimColor wrap="truncate-end">{T(short(oneLine(bad.text), 110))}</Text> : null}
      {agyBgNow.length ? drawAgyBgJobs($, e, agyBgNow, await read($, agyOpen), now) : null}
      {drawAntigravity($, e, agyNow, agyHist, isAgyExpanded, now)}
      {helpers.length ? await drawHelpers($, e, helpers, focused, now) : null}
      {jobsNow.length ? (
        runningRenderCount === 0 && !isOpen ? (
          <Text size="heading" weight="regular" dimColor wrap="truncate-end">{T(`✔ Renders · ${jobsNow.length} completed`)}</Text>
        ) : (
          <Box flexDirection="column">
            <Text size="heading" bold wrap="truncate-end">
              Renders <Text size="heading" weight="regular" dimColor>{T(`${runningRenderCount} running`)}</Text>
            </Text>
            {jobsNow.map(r => (
              <Box flexDirection="row" gap={1} alignItems="center">
                {miniBar($, e, renderPct(r, now), r.status === 'failed')}
                <Text size="heading" weight="regular" dimColor={r.status === 'done'} color={r.status === 'failed' ? 'error' : undefined} wrap="truncate-end">{T(`${`${renderPct(r, now)}% · ${short(oneLine(r.label), 48)} · ${r.status === 'running' ? ago(now - r.startedAt) : r.status}${r.total > 0 ? ` · ${r.done}/${r.total}` : ''}`}`)}</Text>
              </Box>
            ))}
          </Box>
        )
      ) : null}
      {isOpen ? await drawDetails($, e, p, now) : null}
    </Box>
  )
}

// One segment per plan step: green done, amber pulsing current, grey to do.
function stepStripSvg(steps: Step[], w = 380, h = 10): string {
  const n = Math.max(1, steps.length)
  const gap = n > 16 ? 2 : 4
  const sw = (w - gap * (n - 1)) / n
  const segs = steps
    .map((s, i) => {
      const x = (i * (sw + gap)).toFixed(1)
      const fill = s.status === 'completed' ? GREEN : s.status === 'in_progress' ? '#F59E0B' : '#888'
      const op = s.status === 'pending' ? '.3' : '1'
      const pulse = s.status === 'in_progress' ? `<animate attributeName="opacity" values="1;.45;1" dur="1.6s" repeatCount="indefinite"/>` : ''
      return `<rect x="${x}" y="0" width="${sw.toFixed(1)}" height="${h}" rx="${Math.min(h / 2, 3)}" fill="${fill}" fill-opacity="${op}">${pulse}</rect>`
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none">${segs}</svg>`
}

// The step block on the live card: a segmented strip, then (folded card) the last done step,
// the current step in bold and the next two, so the plan reads at a glance.
function drawStepBlock($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], p: Plan, withList: boolean) {
  const { Box, Text } = $.ui.resolve(e)
  const steps = p.steps
  const total = steps.length
  const doneN = steps.filter(s => s.status === 'completed').length
  const curIdx = steps.findIndex(s => s.status === 'in_progress')
  const strip =
    e.surface === 'terminal'
      ? (
          <Text size="heading" weight="regular" wrap="truncate-end">
            {steps.map(s => (
              <Text color={s.status === 'completed' ? 'success' : s.status === 'in_progress' ? '#F59E0B' : undefined} dimColor={s.status === 'pending'}>
                {s.status === 'pending' ? '▱' : '▰'}
              </Text>
            ))}
          </Text>
        )
      : (() => {
          const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
          return <Svg source={stepStripSvg(steps)} alt={`${doneN} of ${total} steps done`} width={380} height={10} />
        })()
  const head = `${doneN}/${total} steps done`
  if (!withList) {
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1} alignItems="center">
          {strip}
          <Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(head)}</Text>
        </Box>
      </Box>
    )
  }
  const anchor = curIdx >= 0 ? curIdx : doneN
  const lastDone = anchor > 0 && steps[anchor - 1]?.status === 'completed' ? anchor - 1 : -1
  const nextUp = steps.map((s, i) => ({ s, i })).filter(x => x.i > anchor && x.s.status === 'pending').slice(0, 2)
  const shownMax = Math.max(anchor, ...nextUp.map(x => x.i))
  const moreAfter = total - 1 - shownMax
  const row = (i: number, s: Step) => {
    const isCur = s.status === 'in_progress'
    const isDone = s.status === 'completed'
    const icon = isDone ? '✔' : isCur ? '▶' : '○'
    return (
      <Text
        size={isCur ? 'heading' : 'footnote'}
        weight={isCur ? 'bold' : 'regular'}
        color={isCur ? '#F59E0B' : isDone ? 'success' : undefined}
        dimColor={!isCur}
        wrap="truncate-end"
      >
        {T(`${icon} ${String(i + 1).padStart(2, ' ')}. ${short(oneLine(s.content), 80)}`)}
      </Text>
    )
  }
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1} alignItems="center">
        {strip}
        <Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(head)}</Text>
      </Box>
      {lastDone > 0 ? <Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(`   ✔ ${lastDone} earlier steps done`)}</Text> : null}
      {lastDone >= 0 ? row(lastDone, steps[lastDone]!) : null}
      {anchor < total ? row(anchor, steps[anchor]!) : null}
      {nextUp.map(x => row(x.i, x.s))}
      {moreAfter > 0 ? <Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(`   + ${moreAfter} more · Details shows all`)}</Text> : null}
    </Box>
  )
}

// A small bar for one parallel task (helper agent, render): SVG on desktop, blocks in a terminal.
function miniBar($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], pct: number, isBad: boolean) {
  const { Text } = $.ui.resolve(e)
  if (e.surface === 'terminal') {
    const filled = Math.round((pct / 100) * 8)
    return (
      <Text size="heading" weight="regular">
        <Text size="heading" weight="regular" color={isBad ? 'error' : 'success'}>{T('█'.repeat(filled))}</Text>
        <Text size="heading" weight="regular" dimColor>{T('░'.repeat(8 - filled))}</Text>
      </Text>
    )
  }
  const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
  return <Svg source={barSvg(pct, isBad, false, false, false, 64, 6)} alt={`${pct}%`} width={64} height={6} />
}

// A helper's share: creeps with its actions while it works, full when done.
// A running helper's share: its to-do list when it keeps one, else its actions against what helpers usually need.
function median(v: number[]): number {
  const a = [...v].sort((p, q) => p - q)
  return a.length ? a[Math.floor(a.length / 2)]! : 0
}
function helperEstimate(x: AgentRow, hist: { calls: number; ms: number }[], now: number): { pct: number; left: string; how: string } {
  const ran = now - x.startedAt
  if (x.planTotal) {
    const pct = Math.min(99, Math.round(((x.planDone ?? 0) + 0.5) / x.planTotal * 100))
    return { pct, left: pct >= 5 ? `about ${ago((ran * (100 - pct)) / pct)} left` : '', how: `step ${Math.min((x.planDone ?? 0) + 1, x.planTotal)}/${x.planTotal}` }
  }
  const usual = Math.max(10, median(hist.map(h => h.calls)) || 30)
  const usualMs = median(hist.map(h => h.ms))
  // Past the usual size: creep toward 95 % instead of sticking at 99.
  const r = x.calls / usual
  const pct = Math.round(r < 0.9 ? r * 100 : 90 + 5 * (1 - Math.exp(-(r - 0.9) * 3)))
  const byRate = pct >= 5 ? (ran * (100 - pct)) / pct : 0
  const byTime = usualMs ? Math.max(0, usualMs - ran) : 0
  const leftMs = byTime && byRate ? (byTime + byRate) / 2 : byRate || byTime
  return { pct, left: leftMs > 20000 ? `about ${ago(leftMs)} left` : pct >= 5 ? 'almost done' : '', how: `estimate: helpers usually take ~${usual} actions` }
}

function agentPct(x: AgentRow): number {
  return x.status === 'running' ? Math.round(90 * (1 - Math.exp(-x.calls / 15))) : 100
}

// A render's share: real counts when known, else an estimate that creeps with time.
// A server/receiver: no end, silence is normal (label checked too, for jobs saved by older versions).
const isServer = (j: { server?: boolean; label: string }) => !!j.server || SERVER_RE.test(j.label)
const SERVER_RE = /\b(receiver|server|serve|listen(?:er|ing)?|http\.server|uvicorn|flask|webhook|dev server)\b/i

// A clock time in a text ("at 21:19", "until 9:05", "à 21h19") → the next moment it is reached after `from`.
function clockTime(text: string, from: number): number {
  const m = text.match(/\b(?:at|until|till|by|à|vers)\s*(\d{1,2})[:h](\d{2})\b/i)
  if (!m) return 0
  const d = new Date(from)
  d.setHours(Number(m[1]), Number(m[2]), 0, 0)
  let t = d.getTime()
  if (t < from - 60000) t += 86400000
  return t
}

// What a background command tells about its end: a sleep/timeout length or a clock time; or that it is a server.
function jobTiming(text: string, start: number): { endsAt?: number; server?: boolean } {
  if (SERVER_RE.test(text)) return { server: true }
  const unit = (u: string | undefined) => (/^h/i.test(u ?? '') ? 3600 : /^m/i.test(u ?? '') ? 60 : 1)
  const s =
    text.match(/\bsleep\s+(\d+(?:\.\d+)?)\s*(s|m|h)?\b/i) ??
    text.match(/Start-Sleep\s+(?:-s(?:econds)?\s+)?(\d+)/i) ??
    text.match(/\btimeout\s+(?:\/t\s+)?(\d+)\b/i)
  if (s) {
    const mins = text.match(/Start-Sleep\s+-m(?:inutes)?\s+(\d+)/i)
    const secs = mins ? Number(mins[1]) * 60 : Number(s[1]) * (s[0].toLowerCase().startsWith('sleep') ? unit(s[2]) : 1)
    if (secs >= 5) return { endsAt: start + secs * 1000 }
  }
  const at = clockTime(text, start)
  return at ? { endsAt: at } : {}
}

function hhmm(t: number): string {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// The background job whose progress is known (N/M, or a known end time): its %, and the time left.
// `said` (Claude's latest words) can give the end time of a wait ("resets at 21:19").
let bgHist: { key: string; ms: number }[] = []
function bgKnown(bg: Awaited<ReturnType<typeof backgroundNow>>, now: number, said = ''): { pct: number; label: string; left: string; guess?: boolean; late?: boolean } | undefined {
  const r = bg.renders.find(x => x.total > 0)
  // Antigravity has its own bar: never the main one.
  const j = bg.jobs.find(x => (x.total ?? 0) > 0 && x.kind !== 'antigravity')
  const timed = bg.jobs
    .filter(x => !isServer(x) && x.kind !== 'workflow' && x.kind !== 'antigravity')
    .map(x => ({ x, endsAt: x.endsAt || (/\b(wait|until|reset|timer|sleep|cooldown)\b/i.test(x.label) ? clockTime(said, x.startedAt) : 0) }))
    .find(o => o.endsAt > o.x.startedAt)
  const learned = bg.jobs
    .filter(x => !isServer(x) && x.kind === 'job' && !x.total)
    .map(x => ({ x, ms: median(bgHist.filter(h => h.key === jobKey(x.label)).map(h => h.ms)) }))
    .find(o => o.ms > 0)
  const pick = r
    ? { pct: renderPct(r, now), label: r.label, startedAt: r.startedAt, endsAt: 0 }
    : j
      ? { pct: Math.min(99, Math.round(((j.done ?? 0) / (j.total ?? 1)) * 100)), label: j.label, startedAt: j.startedAt, endsAt: 0 }
      : timed
        ? {
            pct: Math.max(0, Math.min(99, Math.round(((now - timed.x.startedAt) / (timed.endsAt - timed.x.startedAt)) * 100))),
            label: timed.x.label,
            startedAt: timed.x.startedAt,
            endsAt: timed.endsAt,
          }
        : learned
          ? {
              pct: (() => {
                const f = (now - learned.x.startedAt) / learned.ms
                return Math.round(f < 0.9 ? f * 100 : 90 + 9 * (1 - Math.exp(-(f - 0.9) * 3)))
              })(),
              label: learned.x.label,
              startedAt: learned.x.startedAt,
              endsAt: learned.x.startedAt + learned.ms,
              guess: true,
            }
          : undefined
  if (!pick) return undefined
  if ('guess' in pick) {
    const over = now > pick.endsAt
    return { pct: pick.pct, label: pick.label, left: over ? `longer than usual (past runs ~${ago(pick.endsAt - pick.startedAt)})` : `about ${ago(pick.endsAt - now)} left (from past runs)`, guess: true }
  }
  const ran = now - pick.startedAt
  // Past the announced end: never "99% · ~0 s", say it runs late (Rémy 2026-11-12).
  if (pick.endsAt && now > pick.endsAt + 30000)
    return { pct: pick.pct, label: pick.label, left: `planned ${hhmm(pick.endsAt)} · ${ago(now - pick.endsAt)} late, still running`, late: true }
  const left = pick.endsAt
    ? `~${ago(Math.max(0, pick.endsAt - now))} · ${hhmm(pick.endsAt)}`
    : pick.pct >= 3 && ran > 0
      ? `about ${ago((ran * (100 - pick.pct)) / pick.pct)} left`
      : ''
  return { pct: pick.pct, label: pick.label, left }
}

function renderPct(r: Render, now: number): number {
  if (r.status !== 'running') return 100
  if (r.total > 0) return Math.min(99, Math.round((r.done / r.total) * 100))
  return Math.round(90 * (1 - Math.exp(-(now - r.startedAt) / 120000)))
}

// One file "tile": coloured type pill, name (click opens), what it is · folder · age,
// and actions. On desktop the actions sit on the right and light up on hover; the
// row is a soft rounded card. ⭐ pins it to the card, ✕ hides it from the list.
type TileFile = { path: string; kind: Output['kind'] | 'dir'; desc?: string; at?: number; tag?: string; isNew?: boolean; pinned?: boolean }
function drawFileTile($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], f: TileFile, now: number, onRemove: () => void, idp: string) {
  const { Box, Text, Button } = $.ui.resolve(e)
  const term = e.surface === 'terminal'
  const parts = f.path.split(/[\\/]/)
  const name = parts.pop() ?? f.path
  const dir = formatTailPath(parts.join('\\'), 40)
  const b = fileBadgeInfo(f.path, f.kind === 'dir')
  const icon = f.kind === 'dir' ? '📁' : KIND_ICON[f.kind]
  const sub = idp === 'pin' ? formatTailPath(f.path, 58) : [f.desc ? short(oneLine(f.desc), 46) : '', dir, f.at ? `${ago(Math.max(0, now - f.at))} ago` : ''].filter(Boolean).join(' · ')
  const K = (k: string) => `${idp === 'pin' ? { t: 'kft', o: 'kfo', d: 'kfd', c: 'kfc', x: 'kfx', p: 'kfp' }[k] : (idp === 'pic' ? { t: 'pict', o: 'pic', d: 'dir', c: 'piccopy', x: 'picx', p: 'picpin' } : { t: 'outt', o: 'out', d: 'outdir', c: 'outcopy', x: 'outx', p: 'outpin' })[k]}-${f.path}`
  const scope = `pt-tile-${idp}-${pathKey(f.path)}`.slice(0, 64)
  return (
    <Box
      key={`tile-${idp}-${f.path}`}
      flexDirection="row"
      gap={1}
      alignItems="center"
      paddingX={term ? 0 : 1}
      borderStyle={term ? undefined : 'round'}
      borderColor={f.isNew ? b.color : undefined}
      borderDimColor={!f.isNew}
      hover={term ? undefined : { scope, backgroundColor: '#ffffff10', borderColor: b.color, borderDimColor: false }}
    >
      <Box backgroundColor={b.color} paddingX={1} flexShrink={0}>
        <Text size="footnote" weight="bold" color="#0b0f19">{b.badge}</Text>
      </Box>
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
        <Button key={K('t')} plain onPress={() => void openPicture($, f.path, f.kind === 'dir')}>
          <Text size="heading" weight="bold" wrap="truncate-end">{T(idp === 'pin' ? `${f.kind === 'dir' ? '📁' : '⭐'} ${f.desc || name}` : `${f.pinned ? '⭐' : icon} ${name}`)}</Text>
        </Button>
        {sub || f.isNew || (f.tag && f.tag !== 'viewed') ? (
          <Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(oneLine([f.isNew ? '● NEW' : '', f.tag && f.tag !== 'viewed' ? f.tag : '', sub].filter(Boolean).join(' · ')))}</Text>
        ) : null}
      </Box>
      <Box flexDirection="row" gap={1} alignItems="center" flexShrink={0}>
        <Button key={K('o')} variant="primary" label={T('Open')} onPress={() => void openPicture($, f.path, f.kind === 'dir')} />
        {f.kind === 'dir' ? null : <Button key={K('d')} plain label={T('📂')} onPress={() => void openPicture($, f.path, true)} />}
        <Button key={K('c')} plain label={T('⧉')} onPress={press => void copyText($, f.path, press.surface, 'path')} />
        {f.pinned ? null : <Button key={K('p')} plain label={T('☆')} onPress={() => void pinFile($, f.path, name)} />}
        <Button key={K('x')} plain dimColor label={T('✕')} onPress={onRemove} />
      </Box>
    </Box>
  )
}

// "Made in this task": every file the task made or changed plus the pictures it looked
// at, newest first, with a kind summary and one-click "copy all" / "open folder".
async function drawOutputs($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], outs: Output[], pics: string[] = []) {
  const { Box, Text, Button } = $.ui.resolve(e)
  const now = Date.now()
  const pinnedKeys = new Set((await read($, keyFiles)).map(x => pathKey(x.path)))
  const tiles: TileFile[] = [
    ...[...outs].sort((a, b) => b.at - a.at).map(o => ({ path: o.path, kind: o.kind, desc: o.desc, at: o.at, tag: o.how === 'edited' ? 'edited' : '' })),
    ...pics.filter(x => !outs.some(o => pathKey(o.path) === pathKey(x))).map(x => ({ path: x, kind: 'image' as const, tag: 'viewed' })),
  ].map(t => ({ ...t, pinned: pinnedKeys.has(pathKey(t.path)) }))
  if (!tiles.length) return null
  if (tiles[0] && tiles[0].at && now - tiles[0].at < 3 * 60 * 1000) tiles[0] = { ...tiles[0], isNew: true }
  const picTiles = tiles.filter(t => t.kind === 'image')
  const fileTiles = tiles.filter(t => t.kind !== 'image')
  const onPics = (await read($, viewTab)) === 'pictures' && picTiles.length > 0
  const shown = onPics ? picTiles : fileTiles.length ? fileTiles : picTiles
  const showAll = await read($, outputsAll)
  const visible = showAll ? shown : shown.slice(0, onPics ? 8 : 5)
  const dirs = [...new Set(tiles.map(t => t.path.split(/[\\/]/).slice(0, -1).join('\\')))]
  const summary = outputsLine(outs) || `${tiles.length} files`
  return (
    <Box flexDirection="column" gap={0}>
      <Box flexDirection="row" gap={1} alignItems="center">
        <Text size="heading" weight="bold" wrap="truncate-end">{T('Made in this task')}</Text>
        <Box flexGrow={1} flexShrink={1} minWidth={0}><Text size="footnote" weight="regular" dimColor wrap="truncate-end">{T(summary)}</Text></Box>
        <Button key="out-copyall" plain label={T('⧉ Copy all')} onPress={press => void copyText($, tiles.map(t => t.path).join('\n'), press.surface, 'paths')} />
        {dirs.length === 1 ? <Button key="out-dir" plain label={T('📂 Folder')} onPress={() => void openPicture($, dirs[0]!, false)} /> : null}
      </Box>
      {picTiles.length && fileTiles.length ? (
        <Box flexDirection="row" gap={1} alignItems="center">
          <Button key="tab-files" variant={onPics ? 'secondary' : 'primary'} label={T(`📄 Files · ${fileTiles.length}`)} onPress={() => void update($, viewTab, () => 'overview')} />
          <Button key="tab-pics" variant={onPics ? 'primary' : 'secondary'} label={T(`🖼 Pictures · ${picTiles.length}`)} onPress={() => void update($, viewTab, () => 'pictures')} />
        </Box>
      ) : null}
      {visible.map(t =>
        drawFileTile($, e, t, now, () => {
          const k = pathKey(t.path)
          void update($, outputs, list => list.filter(x => pathKey(x.path) !== k))
          void update($, pictures, list => list.filter(x => pathKey(x) !== k))
        }, t.tag === 'viewed' ? 'pic' : 'out'),
      )}
      {shown.length > visible.length || showAll ? (
        <Button key="outputs-more" plain label={T(showAll ? '▴ Show fewer' : `▾ ${shown.length - visible.length} more`)} onPress={() => void update($, outputsAll, v => !v)} />
      ) : null}
    </Box>
  )
}

function outputsLine(outs: Output[]): string {
  const order: Output['kind'][] = ['video', 'image', 'audio', 'doc', 'file']
  return order
    .map(k => [k, outs.filter(o => o.kind === k).length] as const)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${KIND_NAME[k][n === 1 ? 0 : 1]}`)
    .join(' · ')
}

// Helper agents: a small critter per agent with what it is doing; click one to see its work.
async function drawHelpers(
  $: EngineInterface,
  e: Parameters<EngineInterface['ui']['resolve']>[0],
  helpers: AgentRow[],
  focused: string,
  now: number,
) {
  const { Box, Text, Button } = $.ui.resolve(e)
  const hasSvg = e.surface !== 'terminal'
  const mini = (mood: MascotMood) => {
    if (!hasSvg) return <Text size="heading" weight="regular">{T(mood === 'run' ? '▐▛█▜▌' : mood === 'tired' ? '▐▛█▜▌💦' : '▐▀█▀▌z')}</Text>
    const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
    return <Svg source={mascotSvg(mood, '')} alt={mascotAlt(mood, '')} width={28} height={20} />
  }
  const sel = helpers.find(x => x.id === focused)
  const selLog = sel ? (await allLogs($)).filter(x => x.agent === sel.id && x.kind !== 'internal') : []
  const done = helpers.filter(x => x.status !== 'running').length
  return (
    <Box flexDirection="column">
      <Text size="heading" bold>
        Workers <Text size="heading" weight="regular" dimColor>{T(`${helpers.length - done} working · ${done} done`)}</Text>
      </Text>
      {helpers.map(x => {
        const mood: MascotMood = x.status === 'running' ? 'run' : x.status === 'failed' ? 'tired' : 'sleep'
        const what =
          x.status === 'running'
            ? `now: ${[x.lastAction || 'starting', x.lastDetail].filter(Boolean).join(': ')}${x.lastAt ? ` · ${ago(now - x.lastAt)} ago` : ''}`
            : x.status === 'failed'
              ? '✖ stopped on a problem'
              : `✔ done in ${ago((x.endedAt || now) - x.startedAt)}`
        const pct = x.status === 'done' ? 100 : agentPct(x)
        const meta = [x.status === 'running' ? `${pct}%` : '', `${x.calls} actions`, x.status === 'running' ? ago(now - x.startedAt) : '']
          .filter(Boolean)
          .join(' · ')
        return (
          <Box flexDirection="column">
            <Box flexDirection="row" gap={1} alignItems="center">
              {mini(mood)}
              {miniBar($, e, pct, x.status === 'failed')}
              <Button key={`agent-${x.id}`} plain onPress={() => void update($, focus, f => (f === x.id ? '' : x.id))}>
                {x.id === focused ? '▾ ' : '▸ '}
                {short(x.label, 48)} <Text size="heading" weight="regular" dimColor>{T(`· ${meta}`)}</Text>
              </Button>
            </Box>
            <Text
              size="footnote"
              weight="regular"
              color={x.status === 'failed' ? 'error' : undefined}
              dimColor={x.status !== 'failed'}
              wrap="wrap"
            >
              {T(`      ${short(oneLine(what), 200)}`)}
            </Text>
          </Box>
        )
      })}
      {sel ? (
        <Box flexDirection="column">
          <Text size="heading" weight="regular" dimColor>{T(`   ${summarize(selLog) || 'No actions yet'}.${sel.hiccups ? ` ${sel.hiccups} hiccup${sel.hiccups > 1 ? 's' : ''}.` : ''}`)}</Text>
          {selLog
            .slice(-5)
            .reverse()
            .map(x => (
              <Text size="heading" weight="regular" dimColor={x.state === 'ok'}>{T(`   ${x.state === 'running' ? '●' : x.state === 'error' ? '·' : '✔'} ${x.action}${x.detail ? `: ${x.detail}` : ''} · ${ago(now - x.at)} ago`)}</Text>
            ))}
        </Box>
      ) : null}
    </Box>
  )
}

// When nothing runs, a compact bar stays: the critter (victory jump for 1 min after a
// finished run, then asleep; sweating on a problem), a small bar of the last run, its
// one-sentence summary, Review for the whole run. ✕ shrinks it to the sleeping critter.
const VICTORY_MS = 60000

async function drawReview($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0]) {
  const { Box, Text, Button } = $.ui.resolve(e)
  await read($, tick)
  const now = Date.now()
  const hasSvg = e.surface !== 'terminal'
  const critter = (mood: MascotMood, cw: number, ch: number) => {
    if (!hasSvg) return <Text size="heading" weight="regular">{T(mascotGlyph(mood, Math.floor(now / 1000)))}</Text>
    const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
    return <Svg source={mascotSvg(mood)} alt={mascotAlt(mood)} width={cw} height={ch} />
  }
  const list = await read($, rows)
  const last = [...list].reverse().find(r => r.state === 'final')
  const hidden = await read($, reviewHidden)

  // The reply ended but work goes on: say so, the critter keeps running.
  const bg = await backgroundNow($, now)
  if (bg.any && last?.outcome !== 'problem') {
    // A workflow's own agents are summed up under it, not listed one by one.
    const allHelpers = await read($, agents)
    const wfs = bg.jobs.filter(j => j.kind === 'workflow')
    const inWf = new Set(wfs.flatMap(j => workflowAgents(j, allHelpers).map(a => a.id)))
    const hist0 = await read($, helperHistory)
    const lines: string[] = [
      ...bg.renders.map(r => `● ${short(r.label, 60)} · ${r.total > 0 ? `${r.done}/${r.total} · ` : ''}${ago(now - r.startedAt)}`),
      ...bg.jobs.flatMap(j => {
        if (j.kind === 'antigravity') return [] // its own section below
        const nums = j.total ? `${j.done ?? 0}/${j.total} · ` : j.done !== undefined ? `frame ${j.done} · ` : ''
        const quiet = j.lastOutputAt ? now - j.lastOutputAt : 0
        // a server/receiver waits for input: silence is normal, no warning
        const alive = isServer(j)
          ? ' · 🟢 listening (silence is normal)'
          : j.lastOutputAt
            ? quiet > BG_STALL_MS
              ? ` · ⚠ silent for ${ago(quiet)}`
              : ` · last output ${ago(quiet)} ago`
            : j.outputPath
              ? ' · no output yet'
              : ''
        const head = `● ${j.kind === 'watcher' ? 'Watching: ' : j.kind === 'workflow' ? 'Workflow: ' : ''}${j.label} · ${nums}${ago(now - j.startedAt)}${alive}`
        if (j.kind === 'workflow') return [head, `   ↳ ${workflowDetail(j, allHelpers)}`]
        const tname = j.target ? j.target.split(/[\\/]/).pop() : ''
        const grow = j.target
          ? j.targetSize
            ? `   ↳ writing ${tname} · ${sizeText(j.targetSize)}${j.targetGrewAt && now - j.targetGrewAt < 60000 ? ', growing' : j.targetGrewAt ? `, unchanged ${ago(now - j.targetGrewAt)}` : ''}`
            : `   ↳ ${tname} not written yet`
          : ''
        return [head, ...(grow ? [grow] : []), ...(!j.total && j.lastLine ? [`   ↳ ${j.lastLine}`] : [])]
      }),
      // Helpers (workers) get their own rows below (critter + bar + what each does), not text lines here.
    ].slice(0, 3)
    void hist0
    // This wave's workers: the running ones plus those that finished during this run.
    const waveStart = Math.min(...bg.helpers.map(a => a.startedAt ?? now), now)
    const workers = allHelpers.filter(a => !inWf.has(a.id) && (a.status === 'running' || (a.endedAt && a.endedAt >= waveStart - 5000)))
    const isUltraBg = await read($, ultra)
    // Agents at work (a workflow or helpers): the blue team bar, its share = agents done / agents started.
    const team = wfs.length ? wfs.flatMap(j => workflowAgents(j, allHelpers)) : bg.helpers
    const isTeam = wfs.length > 0 || bg.helpers.length > 0
    const teamDone = team.filter(x => x.status !== 'running').length
    // Known progress: a render/job N/M or a known end time (Claude's words can give it: "resets at 21:19").
    const lastNote = [...(await allLogs($))].reverse().find(x => x.kind === 'note' && !x.agent)?.detail ?? ''
    bgHist = await read($, jobHistory)
    const kb = bgKnown(bg, now, [lastNote, last?.answer ?? '', last?.summary ?? ''].join('\n'))
    // Agents: finished ones count 100 %, running ones their estimate (to-do list, else actions vs. usual helper size).
    const hist = await read($, helperHistory)
    const ests = team.filter(x => x.status === 'running').map(x => ({ x, est: helperEstimate(x, hist, now) }))
    const knownT = isTeam && team.length > 0 && (ests.length > 0 || teamDone > 0)
    const known = !!kb || knownT
    const teamPct = knownT ? Math.min(99, Math.round((teamDone * 100 + ests.reduce((n, o) => n + o.est.pct, 0)) / team.length)) : 0
    const slowest = [...ests].sort((p, q) => p.x.startedAt - q.x.startedAt)[0]?.est
    const pct = kb ? kb.pct : teamPct
    // Background work is always blue (blue to violet in Ultracode).
    const tone = isUltraBg ? '#A78BFA' : '#60A5FA'
    // The headline says what is being done, concretely: the job with known progress first, then a real job,
    // then a helper and what it does, then a workflow; a listening server or a planned check-back last.
    const items: { text: string; at: number }[] = [
      ...(kb ? [{ text: kb.label, at: now }] : []),
      ...bg.renders.filter(r => r.label !== kb?.label).map(r => ({ text: r.label, at: r.startedAt })),
      ...bg.jobs.filter(j => !isServer(j) && j.kind !== 'workflow' && j.kind !== 'antigravity' && j.label !== kb?.label).map(j => ({ text: j.label, at: j.startedAt })),
      ...bg.helpers.filter(a => !inWf.has(a.id)).map(a => ({ text: `${a.label}${a.lastAction ? ` · ${a.lastAction}` : ''}`, at: a.startedAt ?? now })),
      ...wfs.map(j => ({ text: `${j.label} · ${workflowDetail(j, allHelpers)}`, at: j.startedAt })),
      ...bg.jobs.filter(j => isServer(j) && j.label !== kb?.label).map(j => ({ text: `${j.label} (listening)`, at: j.startedAt })),
    ]
    const main = items[0]
    const more = items.length > 1 ? ` +${items.length - 1}` : ''
    const head = main ? `⏳ ${short(main.text, 38)}${more}` : bg.jobs.some(j => j.kind === 'antigravity') ? '⏳ Waiting for Antigravity' : bg.wake ? `⏳ Claude checks back in ${ago(bg.wake - now)}` : '⏳ Finishing in the background'
    // Right of the bar: what is left when known, else how long it has run (never a second "working").
    const leftText = known
      ? kb
        ? kb.late
          ? `⏱ ${kb.left}`
          : [`${kb.guess ? '~' : ''}${pct}%`, kb.left].filter(Boolean).join(' · ')
        : [`~${pct}%`, slowest?.left ?? '', team.length > 1 ? `${teamDone}/${team.length} agents done` : ''].filter(Boolean).join(' · ')
      : main
        ? (() => {
            const fr = bg.jobs.find(j => !j.total && j.done !== undefined)
            const allServers = bg.jobs.length > 0 && bg.jobs.every(isServer) && !bg.renders.length && !bg.helpers.length
            if (allServers) return `listening · up ${ago(now - main.at)}`
            if (fr) return `frame ${fr.done} · ${ago(now - main.at)} (total unknown)`
            if (isTeam) return `${teamDone}/${team.length} agents done · ${ago(now - main.at)}`
            return `running ${ago(now - main.at)} · first run of this kind, no % yet`
          })()
        : (() => {
            // Only Antigravity runs: Claude's own part is done, say so on Claude's bar (Rémy 2026-11-12).
            const ag = bg.jobs.find(j => j.kind === 'antigravity')
            return ag ? `✔ Claude done · waiting ${ago(now - ag.startedAt)}` : ''
          })()
    let bar
    if (hasSvg) {
      const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
      bar = <Svg source={barSvg(known ? pct : 100, false, true, isUltraBg, true, 220, 18)} alt={known ? `${pct}% done` : isTeam ? 'agents working' : 'still working'} width={220} height={18} />
    } else {
      const filled = known ? Math.round((pct / 100) * 24) : 12
      bar = (
        <Text size="heading" weight="regular">
          <Text size="heading" weight="regular" color={tone}>{T((known ? '█' : '▒').repeat(filled))}</Text>
          <Text size="heading" weight="regular" dimColor>{T('░'.repeat(known ? 24 - filled : 0))}</Text>
        </Text>
      )
    }
    const back = bg.wake ? `Claude checks back in ${ago(bg.wake - now)}` : 'Claude picks it up by itself when it ends'
    const isOpen = await read($, expanded)
    const copyText2 = [T(head), ...lines.map(l => T(l)), last?.answer || last?.summary || ''].filter(Boolean).join('\n')
    const cleanSummary = last?.summary ? oneLine(stripModePrefix(last.summary)) : ''
    const bgHead = oneLine(head)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1} alignItems="center">
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            {isUltraBg ? <Text size="footnote" weight="bold" color="#C9A2FF" wrap="truncate-end">⚡ ULTRACODE · SUPER MODE</Text> : null}
            <Text size="title" weight="bold" color={tone} wrap="truncate-end">{T(bgHead)}</Text>
          </Box>
          <Box flexDirection="row" gap={1} alignItems="center" flexShrink={0}>
            <Button key="copy-bg" plain label={T("Copy")} onPress={press => void copyText($, copyText2, press.surface, 'summary')} />
            <Button key="more-bg" label={T(isOpen ? 'Hide details' : 'Details')} onPress={() => void update($, expanded, v => !v)} />
          </Box>
        </Box>
        <Box flexDirection="row" gap={1} alignItems="center">
          {critter(isUltraBg ? 'ultra' : 'run', 56, 36)}
          {bar}
          <Text size="title" weight="bold" color={tone} tabular wrap="truncate-end">{T(leftText)}</Text>
        </Box>
        <Box flexDirection="column">
          {lines.map(l => (
            <Text size="heading" weight="regular" wrap="truncate-end">{T(oneLine(l))}</Text>
          ))}
          <Text size="heading" weight="regular" dimColor wrap="truncate-end">{T(`${back} · you can keep chatting`)}</Text>
          {cleanSummary ? <Text size="heading" weight="regular" dimColor wrap="wrap">{T(`Last update: ${short(cleanSummary, 260)}`)}</Text> : null}
        </Box>
        {workers.length ? await drawHelpers($, e, workers, await read($, focus), now) : null}
        {(await read($, plan)).steps.length > 1 ? drawStepBlock($, e, await read($, plan), !isOpen) : null}
        {bg.jobs.some(j => j.kind === 'antigravity') ? drawAgyBgJobs($, e, bg.jobs.filter(j => j.kind === 'antigravity').slice(0, 3), await read($, agyOpen), now) : null}
        {drawAntigravity($, e, await read($, agyRuns), await read($, agyHistory), await read($, agyExpanded), now)}
        {isOpen ? await drawDetails($, e, await read($, plan), now, true) : null}
      </Box>
    )
  }

  // Nothing yet in this chat, or shrunk: sleeping critter + any active Antigravity/Gemini peer bars.
  if (!last || hidden) {
    const bg = await backgroundNow($, now)
    const agRuns = await read($, agyRuns)
    const agHist = await read($, agyHistory)
    const agExp = await read($, agyExpanded)
    const hasBgAgy = bg.jobs.some(j => j.kind === 'antigravity')
    const agyEl = drawAntigravity($, e, agRuns, agHist, agExp, now)
    const idleRow = (
      <Box flexDirection="row" gap={1} alignItems="center">
        {critter('sleep', 42, 27)}
        <Text size="heading" weight="regular" dimColor wrap="truncate-end">{T(`${last ? 'Idle · all good' : 'Idle · ready'}`)}</Text>
        {last ? <Button key="show-review" plain label={T("Show summary")} onPress={() => void update($, reviewHidden, () => false)} /> : null}
      </Box>
    )
    if (!hasBgAgy && !agyEl) return idleRow
    return (
      <Box flexDirection="column">
        {idleRow}
        {hasBgAgy ? drawAgyBgJobs($, e, bg.jobs.filter(j => j.kind === 'antigravity').slice(0, 3), await read($, agyOpen), now) : null}
        {agyEl}
      </Box>
    )
  }

  const open = await read($, reviewOpen)
  const bad = await read($, issue)
  const p = await read($, plan)
  const helpers = await read($, agents)
  const outs = await read($, outputs)
  const showOuts = await read($, outputsOpen)
  const isProblem = last.outcome === 'problem'
  const justDone = last.outcome === 'done' && now - (last.finishedAt ?? 0) < VICTORY_MS
  const mood: MascotMood = isProblem ? 'tired' : justDone ? 'victory' : 'sleep'
  const lastPct = last.total ? Math.round((last.done / last.total) * 100) : 100
  // Full during the victory jump, then back to empty: ready for the next task.
  const pct = justDone ? 100 : isProblem || last.outcome === 'paused' ? lastPct : 0
  const head = last.title ? `${short(oneLine(last.title), 48)} · ` : ''
  const steps = last.total ? `${last.done}/${last.total} steps` : 'done'
  const hic = last.hiccups ? ` · ${last.hiccups === 1 ? '1 hiccup' : `${last.hiccups} hiccups`} handled` : ''
  const line = oneLine(
    isProblem
      ? `✖ ${head}stopped on a problem${last.total ? ` at step ${Math.min(last.done + 1, last.total)}/${last.total}` : ''}`
      : last.outcome === 'paused'
        ? `⏸ ${head}paused at ${steps} after ${ago(last.took)}`
        : `${justDone ? '🎉' : '✔'} ${head}finished${last.total ? ` ${steps}` : ''}${last.took ? ` in ${ago(last.took)}` : ''}${hic}`,
  )
  let bar
  if (hasSvg) {
    const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
    bar = <Svg source={barSvg(pct, isProblem, false, false, false, 180, 9)} alt={`${pct}% done`} width={180} height={9} />
  } else {
    const filled = Math.round((pct / 100) * 12)
    bar = (
      <Text size="heading" weight="regular">
        <Text size="heading" weight="regular" color={isProblem ? 'error' : 'success'}>{T('█'.repeat(filled))}</Text>
        <Text size="heading" weight="regular" dimColor>{T('░'.repeat(12 - filled))}</Text>
      </Text>
    )
  }
  const cleanSummary2 = last.summary ? oneLine(stripModePrefix(last.summary)) : ''
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1} alignItems="center">
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Text size="heading" weight="bold" color={isProblem ? 'error' : last.outcome === 'done' ? 'success' : undefined} wrap="truncate-end">{T(`${line}`)}</Text>
        </Box>
        <Box flexDirection="row" gap={1} alignItems="center" flexShrink={0}>
          <Button
            key="copy-summary"
            plain
            label={T("Copy")}
            onPress={press =>
              void copyText(
                $,
                [last.answer || last.summary || line, outs.length ? `\nFiles made:\n${outs.map(o => `- ${o.path}  (${o.desc})`).join('\n')}` : ''].join('\n').trim(),
                press.surface,
                'summary',
              )
            }
          />
          <Button key="review" label={T(open ? 'Hide review' : 'Review')} onPress={() => void update($, reviewOpen, v => !v)} />
          <Button key="hide-review" plain label={T("✕")} onPress={() => void update($, reviewHidden, () => true)} />
        </Box>
      </Box>
      <Box flexDirection="row" gap={1} alignItems="center">
        {critter(mood, 50, 32)}
        {bar}
        <Text size="heading" weight="regular" dimColor wrap="truncate-end">{T(`${justDone || isProblem || last.outcome === 'paused' ? `${pct}%` : '0% · ready for the next task'}`)}</Text>
      </Box>
      {cleanSummary2 || outs.length ? (
        <Box flexDirection="column">
          {cleanSummary2 ? <Text size="heading" weight="regular" wrap="truncate-end">{T(short(cleanSummary2, 96))}</Text> : null}
          {outs.length ? (
            <Box flexDirection="row" gap={1} alignItems="center">
              <Button key="outputs" plain label={T(`📦 Outputs (${outs.length})`)} onPress={() => void update($, outputsOpen, v => !v)} />
              <Text size="heading" weight="regular" dimColor wrap="truncate-end">{T(outputsLine(outs))}</Text>
            </Box>
          ) : null}
        </Box>
      ) : null}
      {isProblem && bad ? <Text size="heading" weight="regular" dimColor wrap="truncate-end">{T(short(oneLine(`${bad.title}: ${bad.text}`), 110))}</Text> : null}
      {drawAntigravity($, e, await read($, agyRuns), await read($, agyHistory), await read($, agyExpanded), now)}
      {showOuts && outs.length ? await drawOutputs($, e, outs) : null}
      {open ? await drawDetails($, e, p, now, true, false) : null}
      {open && helpers.length ? await drawHelpers($, e, helpers, await read($, focus), now) : null}
    </Box>
  )
}


export const register: Register = on => {
  let ticker: { cancel: () => void } | undefined

  on('session.start', async ($, e, next) => {
    setMascotTier(tierOf(await read($, modelTier)))
    void syncTier($)
    await $.command.register({ name: 'progress', description: 'Show or hide the progress details in the chat' })
    await $.tool.register({
      name: 'progress',
      description:
        'Update the progress card the user watches in the chat. project (or title): the task in one short sentence (at most 55 characters, e.g. "Making the card show the current task"); set it at the start of every request. steps + doing/done: optional plain-language step list (or use update_plan). note: one line on how the current step is going. render / renders: render/export jobs ({label, done, total, log, status}). picture: absolute path of an image made or checked. file (+ fileLabel) or pin: important files or folders (up to 5) pinned on the card with Open/Folder/Copy buttons; unpin removes a path/label (or "*" clears all).',
      inputSchema: {
        type: 'object',
        properties: {
          project: { type: 'string' },
          title: { type: 'string' },
          steps: { type: 'array', items: { type: 'string' } },
          doing: { type: 'number' },
          done: { oneOf: [{ type: 'number' }, { type: 'array', items: { type: 'number' } }] },
          advance: { type: 'boolean' },
          note: { type: 'string' },
          picture: { type: 'string' },
          file: { type: 'string', description: 'Absolute path of an important file (latest render, deliverable, project folder): pinned on the card with Open and Folder buttons until replaced.' },
          fileLabel: { type: 'string', description: 'Short name for that file, e.g. "Latest render v8".' },
          pin: {
            description: 'Pin 1-5 important files or folders ({path, label} or path string or array).',
            oneOf: [
              { type: 'string' },
              { type: 'object', properties: { path: { type: 'string' }, label: { type: 'string' } }, required: ['path'] },
              { type: 'array', items: { oneOf: [{ type: 'string' }, { type: 'object', properties: { path: { type: 'string' }, label: { type: 'string' } }, required: ['path'] }] } },
            ],
          },
          unpin: { type: 'string', description: 'Path or label of a pinned file/folder to remove (or "*" to clear all pins).' },
          action: { description: 'Optional action entry (string or {action, detail, kind, status}) to record in the live action trail.' },
          actions: { type: 'array', description: 'Optional list of action entries (strings or {action, detail, kind, status}) to record in the live action trail.' },
          ultra: { type: 'boolean', description: 'Preview only: true shows the Ultracode super-mode look, false turns it back off.' },
          render: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              done: { type: 'number' },
              total: { type: 'number' },
              status: { type: 'string', enum: ['running', 'done', 'failed'] },
              log: { type: 'string', description: 'Absolute path of a log the render writes: the card reads it live (N/M, frame N, %).' },
            },
            required: ['label'],
          },
          renders: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                label: { type: 'string' },
                done: { type: 'number' },
                total: { type: 'number' },
                status: { type: 'string', enum: ['running', 'done', 'failed'] },
                log: { type: 'string' },
              },
              required: ['label'],
            },
          },
        },
      },
      isDeferred: false,
    })
    const now = Date.now()
    await resetRequest($, false)
    await update($, activity, () => ({ isWorking: false, lastAction: 'idle', lastAt: 0, turnAt: 0, calls: 0 }))
    await update($, bgJobs, () => [])
    await update($, wakeAt, () => 0)
    await update($, issue, () => null)
    await update($, rows, list =>
      list.map(r => (r.state === 'live' ? { ...r, state: 'final' as const, outcome: 'paused' as const, finishedAt: r.finishedAt || now } : r)),
    )
    ticker?.cancel()
    ticker = $.clock.every(CLOCK_MS, async () => {
      const a = await read($, activity)
      const bg = await read($, bgJobs)
      const rs = await read($, renders)
      const agWorkers = await read($, agents)
      const active =
        a.isWorking ||
        bg.length > 0 ||
        rs.some(r => r.status === 'running') ||
        agWorkers.some(w => w.status === 'running')

      if (active) {
        await pollLive($)
        await flushClaudeSessionLive($)
        await stallNotify($)
        await update($, tick, n => (n ?? 0) + 1)
      }
    })
    return next(e)
  })

  on('prompt.attachment', async ($, e, next) => {
    const nm = (e as { type?: string; name?: string }).type || (e as { name?: string }).name
    if (nm === 'ultra_effort_enter' || nm === 'ultra_effort_exit') {
      await update($, ultra, () => nm === 'ultra_effort_enter')
    }
    if (typeof e.text === 'string' && e.text.includes('<task-notification>')) {
      await clearEnded($, e.text)
    }
    return next(e)
  })

  on('session.receive', async ($, e, next) => {
    if (typeof e.text === 'string' && e.text.includes('<task-notification>')) {
      await clearEnded($, e.text)
    }
    return next(e)
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const rawText = str((e.props as { text?: unknown })?.text)
    const text = plainLine(rawText)
    if (text) {
      const now = Date.now()
      const step = (await read($, plan)).steps.find(x => x.status === 'in_progress')?.content ?? ''
      const id = `say:${e.requestId || now}`
      liveNotes = [...liveNotes.filter(x => x.id !== id), { id, at: now, action: 'note', detail: short(text, 400), state: 'ok' as const, step, kind: 'note' }].slice(-100)
    }
    return next(e)
  })

  on('command.run', { command: 'progress' }, async $ => {
    await update($, expanded, v => !v)
    return { text: 'Progress details toggled.' }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) {
      // A helper agent started: name it from the app's agent list.
      const agentId = e.agentId
      const now = Date.now()
      let label = ''
      try {
        const info = (await $.agent.list()).find(x => x.id === agentId)
        label = info?.name || info?.description || info?.type || ''
      } catch {
        label = ''
      }
      await update($, agents, list => {
        const old = list.find(x => x.id === agentId)
        const row: AgentRow = old
          ? { ...old, status: 'running', lastAt: now }
          : {
              id: agentId,
              label: short(label || `Helper ${list.length + 1}`, 40),
              startedAt: now,
              endedAt: 0,
              status: 'running',
              lastAction: 'starting',
              lastDetail: '',
              lastAt: now,
              calls: 0,
              hiccups: 0,
            }
        return [...list.filter(x => x.id !== agentId), row].slice(-12)
      })
    }
    if (e.agentId === undefined) {
      await syncTier($)
      const now = Date.now()
      if (e.text.includes('<task-notification>')) await clearEnded($, e.text)
      else {
        const said = detectLang(e.text)
        if (said) {
          await update($, lang, () => said)
          setLang(said)
        }
      }
      // Claude is awake again: an old check-back no longer says anything (it plans a new one if needed).
      await update($, wakeAt, () => 0)
      if (e.text) {
        // A new request: a fresh bar, and a new card placed in the chat.
        // The title starts as the request in one sentence; Claude's own project name replaces it.
        const task = e.text.includes('<task-notification>') ? '' : taskOf(e.text)
        // A background job waking Claude up is the same task: keep its title.
        await update($, plan, p => ({ ...p, project: task || p.project, steps: [], note: '' }))
        await update($, issue, () => null)
        await resetRequest($, true)
        await update($, activity, a => ({
          ...a,
          turnId: e.turnId,
          stepKey: '',
          stepCalls: 0,
          stepStartedAt: 0,
          stepDurations: [],
          failStreak: 0,
          hiccups: 0,
        }))
        await placeLive($, e.turnId, 0, now, { state: 'final', outcome: 'paused' })
      }
      const startAction = e.text && !e.text.includes('<task-notification>') ? 'Planning approach' : 'Getting started'
      await update($, activity, a => ({ ...a, isWorking: true, lastAction: startAction, lastAt: now, turnAt: e.text ? now : a.turnAt || now }))
      await refreshStatus($)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const ev = e as { agentId?: string; reason?: string }
    if (ev.agentId !== undefined) {
      const agentId = ev.agentId
      const failed = ev.reason === 'error' || ev.reason === 'refusal'
      const endAt = Date.now()
      const was = (await read($, agents)).find(x => x.id === agentId)
      if (was && !failed && was.status === 'running' && was.calls >= 3)
        await update($, helperHistory, h => [...h, { calls: was.calls, ms: endAt - was.startedAt }].slice(-20))
      await update($, agents, list =>
        list.map(x => (x.id === agentId ? { ...x, status: failed ? ('failed' as const) : ('done' as const), endedAt: endAt } : x)),
      )
    }
    if (ev.agentId === undefined) {
      const now = Date.now()
      const before = await read($, activity)
      await update($, activity, a => ({ ...a, isWorking: false, lastAction: 'waiting for you', lastAt: now }))
      if (ev.reason === 'error' || ev.reason === 'refusal') {
        await update($, issue, () => ({
          at: now,
          tool: 'Claude',
          title: ev.reason === 'error' ? 'the run ended on an API error' : 'the model refused',
          text: `The last run ended with reason "${ev.reason}".`,
          big: true,
        }))
      } else {
        // Claude answered: whatever failed on the way, it got past it (or said so in its answer).
        await update($, issue, () => null)
      }
      await update($, renders, list =>
        list.map(r => (r.status === 'running' && r.id.startsWith('auto:') ? { ...r, status: 'done' as const, endedAt: now } : r)),
      )

      const pl = await read($, plan)
      const bad = await read($, issue)
      const m = measure(pl, before, now)
      const took = before.turnAt ? now - before.turnAt : 0
      const aborted = ev.reason === 'aborted' || (e as { isAborted?: boolean }).isAborted === true
      const ansText = str((e as { answer?: unknown }).answer)
      const outcome: Row['outcome'] = bad ? 'problem' : aborted && (m.total ? m.done < m.total : !ansText.trim()) ? 'paused' : 'done'
      const stillRunning = (await backgroundNow($, now)).any
      if (outcome === 'done' && pl.steps.length && !stillRunning) {
        // The run ended normally: every step counts as done (the app's wrap-up ticks them off).
        await update($, plan, x => ({ ...x, steps: x.steps.map(st => ({ ...st, status: 'completed' as const })) }))
      }
      const summary = firstSentence(str((e as { answer?: unknown }).answer))
      // The live row can be lost (the session restarted or moved folder mid-run): add one so
      // the end of the run still shows (victory, summary).
      const turnId = str((e as { turnId?: unknown }).turnId) || before.turnId || String(now)
      await update($, rows, list =>
        list.some(r => r.state === 'live')
          ? list
          : [
              ...list,
              {
                id: `run-${turnId}-end`,
                turnId,
                state: 'live' as const,
                title: '',
                startedAt: before.turnAt || now,
                took: 0,
                outcome: 'done' as const,
                done: 0,
                total: 0,
                hiccups: 0,
              },
            ].slice(-80),
      )
      await update($, rows, list =>
        list.map(r =>
          r.state === 'live'
            ? {
                ...r,
                state: 'final' as const,
                outcome,
                title: pl.project,
                took,
                done: outcome === 'done' && !stillRunning ? m.total : m.done,
                total: m.total,
                hiccups: before.hiccups ?? 0,
                summary,
                answer: str((e as { answer?: unknown }).answer).slice(0, 20000),
                finishedAt: now,
              }
            : r,
        ),
      )
      if (pl.steps.length && took > 20000) {
        const msg =
          outcome === 'problem'
            ? `✖ Stopped on a problem at step ${m.step}/${m.total}`
            : outcome === 'done'
              ? `✔ Finished ${m.total}/${m.total} steps in ${ago(took)}`
              : `⏸ Paused at step ${m.step}/${m.total} after ${ago(took)}`
        void toastT($, pl.project ? `${msg} · ${pl.project}` : msg)
      }
      await refreshStatus($)
    }
    return next(e)
  })

  on('tool.call', { tool: OWN_TOOL }, async ($, e) => {
    const args = e as Record<string, unknown>
    const now = Date.now()
    const projTitle = str(args.project) || str(args.title)
    const noteStr = typeof args.note === 'string' ? stripModePrefix(args.note) : undefined
    await update($, plan, p => {
      let steps = p.steps.map(s => ({ ...s }))
      if (Array.isArray(args.steps) && args.steps.length) {
        steps = args.steps.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((c, idx) => ({
          content: c.trim(),
          status: idx === 0 ? ('in_progress' as const) : ('pending' as const),
        }))
      } else if (Array.isArray(args.items)) {
        steps = applyPlanCall(steps, args)
      }
      if (typeof args.done === 'number' && args.done >= 1) {
        steps = steps.map((s, idx) =>
          idx < (args.done as number)
            ? { ...s, status: 'completed' as const }
            : idx === (args.done as number)
              ? { ...s, status: 'in_progress' as const }
              : s.status === 'in_progress'
                ? { ...s, status: 'pending' as const }
                : s,
        )
      } else if (Array.isArray(args.done) || args.advance === true || typeof args.start === 'number') {
        steps = applyPlanCall(steps, args)
      }
      if (typeof args.doing === 'number' && args.doing >= 1 && steps[args.doing - 1]) {
        const dIdx = args.doing - 1
        steps = steps.map((s, idx) =>
          idx < dIdx
            ? { ...s, status: 'completed' as const }
            : idx === dIdx
              ? { ...s, status: 'in_progress' as const }
              : s.status === 'in_progress'
                ? { ...s, status: 'pending' as const }
                : s,
        )
      }
      return {
        ...p,
        project: projTitle || p.project,
        steps,
        note: noteStr !== undefined ? noteStr : p.note,
        updatedAt: now,
      }
    })
    if (noteStr) {
      const step = (await read($, plan)).steps.find(s => s.status === 'in_progress')?.content ?? ''
      await update($, log, list =>
        [...list, { id: `note:${now}`, at: now, action: 'note', detail: noteStr, state: 'ok' as const, step, kind: 'note' }].slice(-200),
      )
    }
    const doneIdxLog = typeof args.done === 'number' ? Math.max(0, Math.round(args.done)) : 0
    if (doneIdxLog > 0) {
      const plNow = await read($, plan)
      const doneStep = plNow.steps[doneIdxLog - 1]?.content
      if (doneStep) {
        await update($, log, list =>
          [...list, { id: `step:${now}:${doneIdxLog}`, at: now, action: 'completed step', detail: short(doneStep, 80), state: 'ok' as const, step: doneStep, kind: 'step' }].slice(-200),
        )
      }
    }
    const rawActions = [
      ...(args.action !== undefined ? [args.action] : []),
      ...(Array.isArray(args.actions) ? args.actions : []),
    ]
    if (rawActions.length) {
      const curStep = (await read($, plan)).steps.find(s => s.status === 'in_progress')?.content ?? ''
      const customEntries: LogEntry[] = []
      rawActions.forEach((item, idx) => {
        if (typeof item === 'string' && item.trim()) {
          customEntries.push({
            id: `act:${now}:${idx}`,
            at: now,
            action: short(item.trim(), 60),
            detail: '',
            state: 'ok',
            step: curStep,
            kind: 'other',
          })
        } else if (item && typeof item === 'object') {
          const o = item as Record<string, unknown>
          const act = short(str(o.action) || str(o.label) || str(o.title) || 'updating progress', 60)
          const det = short(str(o.detail) || str(o.target), 80)
          const k = str(o.kind) || str(o.category) || 'other'
          const st: LogEntry['state'] =
            o.state === 'running' || o.status === 'running' ? 'running' : o.state === 'error' || o.status === 'error' ? 'error' : 'ok'
          customEntries.push({
            id: `act:${now}:${idx}`,
            at: now,
            action: act,
            detail: det,
            state: st,
            step: curStep,
            kind: k,
          })
        }
      })
      if (customEntries.length) {
        await update($, log, list => [...list, ...customEntries].slice(-200))
        const latest = customEntries[customEntries.length - 1]!
        await update($, activity, a => ({ ...a, lastAction: latest.action, lastAt: now, calls: a.calls + customEntries.length }))
      }
    }
    if (typeof args.ultra === 'boolean') await update($, ultra, () => args.ultra === true)
    const unpinArg = str(args.unpin)
    if (unpinArg) await unpinFile($, unpinArg)
    const kf = str(args.file)
    if (kf) await pinFile($, kf, str(args.fileLabel))
    if (args.pin !== undefined) {
      const pins = Array.isArray(args.pin) ? args.pin : [args.pin]
      for (const item of pins) {
        if (typeof item === 'string' && item.trim()) await pinFile($, item.trim(), '')
        else if (item && typeof item === 'object' && typeof (item as { path?: unknown }).path === 'string') {
          await pinFile($, ((item as { path: string }).path).trim(), str((item as { label?: unknown }).label))
        }
      }
    }
    const pic = str(args.picture)
    if (pic && (await exists($, pic))) await update($, pictures, list => mergePaths([pic], list).slice(0, 40))
    const said = noteStr || (await read($, plan)).steps.find(x => x.status === 'in_progress')?.content || 'Picture'
    if (pic) await noteOutputs($, [pic], 0, said, 'made')
    const renderItems: { id?: unknown; label?: unknown; done?: unknown; total?: unknown; status?: unknown; log?: unknown }[] = []
    if (args.render && typeof args.render === 'object') renderItems.push(args.render as Record<string, unknown>)
    if (Array.isArray(args.renders)) {
      for (const ri of args.renders) if (ri && typeof ri === 'object') renderItems.push(ri as Record<string, unknown>)
    }
    for (const r of renderItems) {
      if (typeof r.label !== 'string' || !r.label.trim()) continue
      const label = r.label.trim()
      if (r.status === 'done') await noteOutputs($, label.match(OUT_RE) ?? [], 0, said, 'made')
      const status = r.status === 'done' || r.status === 'failed' ? r.status : 'running'
      const rid = typeof r.id === 'string' && r.id ? `tool:${r.id}` : `tool:${label}`
      await update($, renders, list => {
        const old = list.find(x => x.id === rid || x.label === label)
        const row: Render = {
          id: old?.id ?? rid,
          label,
          startedAt: old?.startedAt ?? now,
          endedAt: status === 'running' ? 0 : now,
          status,
          done: typeof r.done === 'number' ? r.done : (old?.done ?? 0),
          total: typeof r.total === 'number' ? r.total : (old?.total ?? 0),
          ...(typeof r.log === 'string' && r.log ? { logPath: r.log } : old?.logPath ? { logPath: old.logPath } : {}),
          ...(old?.linkedBgId ? { linkedBgId: old.linkedBgId } : {}),
        }
        return [row, ...list.filter(x => x.id !== row.id && x.label !== label)].slice(0, 20)
      })
    }
    await refreshStatus($)
    return { result: 'Progress updated.' }
  })

  on('tool.call', async ($, e, next) => {
    const now = Date.now()
    const args = e as unknown as Record<string, unknown>
    const id = e.tool_use_id ?? `${now}`
    const agentId = (e as { agentId?: string }).agentId
    // Collect loaded skills (Skill tool or SKILL.md reads) across lead and worker agents
    if (e.tool === 'Skill') {
      const sk = str(args.skill) || str(args.name)
      if (sk) await update($, skills, list => (list.includes(sk) ? list : [...list, sk].slice(-12)))
    } else if (e.tool === 'Read') {
      const fp = str(args.file_path) || str(args.path)
      const sm = fp.match(/[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i)
      if (sm?.[1]) await update($, skills, list => (list.includes(sm[1]!) ? list : [...list, sm[1]!].slice(-12)))
    }
    const agyMeta = parseAgyCallMeta(e.tool, args)
    if (agyMeta) {
      const agyEntry: AgyRun = {
        id: `tool:${id}`,
        tool: agyMeta.tool,
        model: agyMeta.model,
        mode: agyMeta.mode,
        label: agyMeta.label,
        action: agyMeta.action,
        startedAt: now,
        endedAt: 0,
        updatedAt: now,
        status: 'running',
        ...(agentId ? { agentId } : {}),
      }
      await update($, agyRuns, list => [agyEntry, ...list.filter(x => x.id !== agyEntry.id)].slice(0, 12))
    }
    if (agentId !== undefined) {
      // A helper agent's action: tracked on its own row, never on the main bar.
      const action = friendly(e.tool)
      const detail = detailOf(e.tool, args)
      // A helper that keeps a to-do list: its real steps done / total.
      const todo = (args.todos ?? args.items) as { status?: string }[] | undefined
      const planNums = Array.isArray(todo) && todo.length ? { planDone: todo.filter(t => t.status === 'completed').length, planTotal: todo.length } : {}
      await update($, agents, list =>
        list.map(x => (x.id === agentId ? { ...x, ...planNums, lastAction: action, lastDetail: detail, lastAt: now, calls: x.calls + 1 } : x)),
      )
      await update($, log, list =>
        [...list, { id, at: now, action, detail, state: 'running' as const, step: '', kind: kindOf(e.tool), agent: agentId }].slice(-300),
      )
      await update($, activity, a => ({ ...a, lastAt: now }))
      const ran = await next(e)
      const endA = Date.now()
      const failed = ran.isError === true
      if (agyMeta) {
        const key = `${agyMeta.tool}:${agyMeta.model}`.toLowerCase()
        if (!failed) await update($, agyHistory, h => [...h, { key, ms: endA - now }].slice(-30))
        await update($, agyRuns, list =>
          list.map(x =>
            x.id === `tool:${id}`
              ? { ...x, status: failed ? ('failed' as const) : ('done' as const), endedAt: endA, updatedAt: endA, action: failed ? 'Failed' : 'Completed' }
              : x,
          ),
        )
      }
      await update($, log, list => list.map(x => (x.id === id ? { ...x, state: failed ? ('error' as const) : ('ok' as const) } : x)))
      if (failed) await update($, agents, list => list.map(x => (x.id === agentId ? { ...x, hiccups: x.hiccups + 1 } : x)))
      await update($, activity, a => ({ ...a, lastAt: endA }))
      return ran
    }
    const act = describeToolAction(e.tool, args)
    await update($, activity, a => ({
      ...a,
      isWorking: true,
      lastAction: INTERNAL.has(e.tool) ? (a.lastAction && a.lastAction !== 'waiting for you' && a.lastAction !== 'idle' ? a.lastAction : act.activeLabel) : act.activeLabel,
      lastAt: now,
      calls: a.calls + 1,
    }))

    if (e.tool === 'mcp__ccd_turn__wrap_up') {
      await update($, plan, x => ({ ...x, steps: x.steps.map(st => ({ ...st, status: 'completed' as const })), updatedAt: now }))
    }
    if (e.tool === PLAN_TOOL) {
      const before = await read($, plan)
      const doneBefore = before.steps.filter(s => s.status === 'completed').length
      const steps = applyPlanCall(before.steps, args)
      await update($, plan, p => ({ ...p, steps, updatedAt: now }))
      const doneAfter = steps.filter(s => s.status === 'completed').length
      // A step finished mid-run: leave a "✔ step done" line and move the live card down.
      const turnId = (await read($, activity)).turnId
      if (turnId && doneAfter > doneBefore && doneAfter < steps.length && !Array.isArray(args.items)) {
        const finished = steps[doneAfter - 1]?.content ?? ''
        await placeLive($, turnId, doneAfter, now, { state: 'step', title: finished, done: doneAfter, total: steps.length })
      }
    }

    const stepAtStart = (await read($, plan)).steps.find(s => s.status === 'in_progress')?.content ?? ''
    await update($, log, list =>
      [
        ...list,
        { id, at: now, action: friendly(e.tool), detail: detailOf(e.tool, args), state: 'running' as const, step: stepAtStart, kind: kindOf(e.tool) },
      ].slice(-200),
    )


    const cmd = str(args.command)
    const isRender = (e.tool === 'Bash' || e.tool === 'PowerShell') && isRenderCommand(cmd)
    if (isRender) {
      const label = short(str(args.description) || cmd, 60)
      await update($, renders, list =>
        [{ id: `auto:${id}`, label, startedAt: now, endedAt: 0, status: 'running' as const, done: 0, total: 0 }, ...list].slice(0, 20),
      )
    }

    await update($, activity, a =>
      a.stepKey === stepAtStart
        ? { ...a, stepCalls: (a.stepCalls ?? 0) + 1 }
        : {
            ...a,
            stepKey: stepAtStart,
            stepCalls: 0,
            stepStartedAt: now,
            stepDurations: a.stepKey && a.stepStartedAt ? [...(a.stepDurations ?? []), now - a.stepStartedAt].slice(-20) : (a.stepDurations ?? []),
          },
    )
    await refreshStatus($)

    const ran = await next(e)
    const end = Date.now()
    const failed = ran.isError === true
    if (!failed) {
      // Work that goes on after the reply: a background command or watcher, a planned check-back.
      const res = (ran as { result?: unknown }).result as { backgroundTaskId?: unknown; taskId?: unknown; task_id?: unknown } | undefined
      const text = str((ran as { text?: unknown }).text)
      const canSpawnBg = BG_CAPABLE_TOOLS.has(e.tool)
      const bgId = !canSpawnBg
        ? ''
        : str(res?.backgroundTaskId) ||
          str(res?.taskId) ||
          str(res?.task_id) ||
          (args.run_in_background === true || e.tool === 'Monitor' || e.tool === 'Workflow'
            ? (text.match(/task[ _-]?id:?\s*`?([\w-]{4,})/i)?.[1] ?? text.match(/\bID:?\s*`?([\w-]{4,})/)?.[1] ?? '')
            : '')
      if (bgId && canSpawnBg && (args.run_in_background === true || e.tool === 'Monitor' || e.tool === 'Workflow' || str(res?.backgroundTaskId))) {
        // A resumed or edited workflow passes scriptPath, not the script: read its meta from the file.
        let script = str(args.script)
        if (!script && e.tool === 'Workflow' && str(args.scriptPath)) {
          try {
            script = (await $.fs.read(str(args.scriptPath))).slice(0, 4000)
          } catch {
            script = ''
          }
        }
        const wfName = e.tool === 'Workflow' ? script.match(/description:\s*['"`]([^'"`]+)/)?.[1] || script.match(/name:\s*['"`]([^'"`]+)/)?.[1] || str(args.name) || 'multi-agent workflow' : ''
        const label = short(wfName || str(args.description) || str(args.command) || friendly(e.tool), 70)
        const outputPath = text.match(/(?:written to|Output(?: file)?):?\s*([A-Za-z]:[\\/][^\n]+?\.(?:output|log|txt)|\/[^\s]+?\.(?:output|log|txt))/i)?.[1] ?? ''
        const phaseBlock = script.match(/phases:\s*\[([\s\S]*?)\]/)?.[1] ?? ''
        const phases = [...phaseBlock.matchAll(/title:\s*['"`]([^'"`]+)/g)].map(x => x[1])
        await update($, bgJobs, list =>
          [
            ...list.filter(j => j.id !== bgId),
            {
              id: bgId,
              label,
              kind: e.tool === 'Monitor' ? 'watcher' : e.tool === 'Workflow' ? 'workflow' : /gemini-bg\.mjs/i.test(str(args.command)) ? 'antigravity' : 'job',
              startedAt: end,
              ...jobTiming(`${label}\n${str(args.command)}`, end),
              ...(outputPath ? { outputPath } : {}),
              ...(targetOf(str(args.command)) ? { target: targetOf(str(args.command)) } : {}),
              ...(phases.length ? { phases } : {}),
            },
          ].slice(-12),
        )
      }
      if (e.tool === 'ScheduleWakeup') {
        const secs = typeof args.delaySeconds === 'number' ? args.delaySeconds : 0
        await update($, wakeAt, () => (args.stop === true || !secs ? 0 : end + secs * 1000))
      }
      if (e.tool === 'TaskStop') {
        const gone = str(args.task_id) || str(args.shell_id)
        if (gone) await update($, bgJobs, list => list.filter(j => j.id !== gone))
      }
    }
    await update($, log, list => list.map(x => (x.id === id ? { ...x, state: failed ? ('error' as const) : ('ok' as const) } : x)))
    if (agyMeta) {
      const key = `${agyMeta.tool}:${agyMeta.model}`.toLowerCase()
      if (!failed) await update($, agyHistory, h => [...h, { key, ms: end - now }].slice(-30))
      const imgMatch = str((ran as { text?: unknown }).text).match(/Generated image saved to:\s*([^\n(]+)/i)?.[1]?.trim()
      await update($, agyRuns, list =>
        list.map(x =>
          x.id === `tool:${id}`
            ? {
                ...x,
                status: failed ? ('failed' as const) : ('done' as const),
                endedAt: end,
                updatedAt: end,
                action: failed ? 'Failed' : imgMatch ? 'Saved image' : 'Completed',
                ...(imgMatch ? { outputPath: imgMatch } : {}),
              }
            : x,
        ),
      )
      if (!failed && imgMatch) {
        if (await exists($, imgMatch)) await update($, pictures, list => mergePaths([imgMatch], list).slice(0, 40))
        await noteOutputs($, [imgMatch], 0, agyMeta.label || 'Generated in Antigravity', 'made')
      }
    }
    if (isRender && args.run_in_background !== true) {
      await update($, renders, list =>
        list.map(r => (r.id === `auto:${id}` ? { ...r, status: failed ? ('failed' as const) : ('done' as const), endedAt: end } : r)),
      )
    }
    if (!failed) {
      // Pictures: image paths the action wrote, read or named, kept only if the file is really there.
      const text = [str(args.file_path), str(args.command)].join('\n')
      const candidates = [...new Set(text.match(IMAGE_RE) ?? [])].slice(0, 10)
      const real: string[] = []
      for (const c of candidates) if (await exists($, c)) real.push(c)
      if (real.length) await update($, pictures, list => mergePaths(real, list).slice(0, 40))
      // Outputs: files this action wrote (Write/Edit), or files a command made during this task.
      const why = str(args.description) || stepAtStart || friendly(e.tool)
      if (e.tool === 'Write' || e.tool === 'Edit' || e.tool === 'NotebookEdit') {
        await noteOutputs($, [str(args.file_path) || str(args.notebook_path)], 0, why, e.tool === 'Write' ? 'made' : 'edited')
      } else if (e.tool === 'Bash' || e.tool === 'PowerShell') {
        const since = (await read($, activity)).turnAt || end - 600000
        await noteOutputs($, str(args.command).match(OUT_RE) ?? [], since, why, 'made')
      }
    }
    if (failed && !INTERNAL.has(e.tool)) {
      // A failure: a hiccup until it repeats 3 times or the run ends on it.
      await update($, activity, a => ({ ...a, failStreak: (a.failStreak ?? 0) + 1, hiccups: (a.hiccups ?? 0) + 1 }))
      await update($, issue, () => ({ at: end, tool: e.tool, title: `${friendly(e.tool)} failed`, text: short(ran.text ?? 'No error text.', 600) }))
    } else if (!failed) {
      await update($, activity, a => ({ ...a, failStreak: 0 }))
      await update($, issue, cur => (cur && !cur.big && cur.tool === e.tool ? null : cur))
    }
    await update($, activity, a => ({
      ...a,
      lastAt: end,
      lastAction: a.isWorking
        ? INTERNAL.has(e.tool)
          ? a.lastAction || 'Analyzing next step'
          : act.afterLabel
        : a.lastAction,
    }))
    await refreshStatus($)
    return ran
  })

  // The rows placed in the conversation.
  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    await useLang($)
    if (e.props.plugin !== PLUGIN) return next(e)
    const list = await read($, rows)
    const row = list.find(r => r.id === e.props.id)
    if (!row) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const isLatest = list[list.length - 1]?.id === row.id
    const svg = e.surface === 'terminal' ? null : $.ui.resolve(e)
    const critterOf = (mood: MascotMood, cw: number, ch: number) =>
      svg && 'Svg' in svg ? (
        (() => {
          const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
          return <Svg source={mascotSvg(mood)} alt={mascotAlt(mood)} width={cw} height={ch} />
        })()
      ) : (
        <Text size="heading" weight="regular">{T(mascotGlyph(mood, 0))}</Text>
      )

    // A finished step: one quiet line.
    if (row.state === 'step') {
      return (
        <Text size="heading" weight="regular" dimColor>
          <Text size="heading" weight="regular" color="success">{T(`✔`)}</Text> Step {row.done}/{row.total} done: {row.title} · {ago(row.took)}
        </Text>
      )
    }

    // The run's summary.
    if (row.state === 'final') {
      const bad = await read($, issue)
      const head = row.title ? `${row.title} · ` : ''
      if (row.outcome === 'problem') {
        const open = isLatest && bad !== null
        return (
          <Box flexDirection="column" gap={1}>
            <Text size="heading" color="error" bold>{T(`✖${head}stopped on a problem${row.total ? ` at step ${Math.min(row.done + 1, row.total)}/${row.total}` : ''}`)}</Text>
            {open ? <Text size="heading" weight="regular" dimColor>{T(short(`${bad.title}: ${bad.text}`, 140))}</Text> : null}
          </Box>
        )
      }
      const steps = row.total ? `${row.done}/${row.total} steps` : 'done'
      const hic = row.hiccups ? ` · ${row.hiccups === 1 ? '1 hiccup' : `${row.hiccups} hiccups`} handled` : ''
      const line =
        row.outcome === 'paused'
          ? `⏸ ${head}paused at ${steps} after ${ago(row.took)}`
          : `✔ ${head}finished ${steps} in ${ago(row.took)}${hic}`
      return isLatest ? (
        <Box flexDirection="row" gap={1} alignItems="center">
          {critterOf('sleep', 42, 30)}
          <Text size="heading" weight="regular" dimColor={row.outcome === 'paused'} color={row.outcome === 'done' ? 'success' : undefined}>{T(`${line}`)}</Text>
        </Box>
      ) : (
        <Text size="heading" weight="regular" dimColor>{T(line)}</Text>
      )
    }

    return drawLive($, e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    await useLang($)
    let others: unknown = null
    try {
      others = await next(e)
    } catch {
      others = null
    }
    try {
      // A question box (survey) holds the band: keep one compact line above it, never vanish.
      if (e.props.hasSurvey) return await drawCompact($, e, e.props.isWorking, others)
      return await drawBand($, e, e.props.isWorking, others)
    } catch (err) {
      // Never vanish: note the error and show a plain line above the app's own band.
      await noteDebug($, { bandError: String(err), working: e.props.isWorking })
      const { Box: B, Text: T } = $.ui.resolve(e)
      return (
        <B flexDirection="column">
          <T size="heading" weight="regular" dimColor>{e.props.isWorking ? 'Claude is working…' : 'Idle · ready'}</T>
          {others as never}
        </B>
      )
    }
  })
}

// One line, above a question box: critter, where things stand, the % and the summary.
async function drawCompact($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], isWorking: boolean, rest: unknown) {
  const { Box, Text } = $.ui.resolve(e)
  await read($, tick)
  const now = Date.now()
  const p = await read($, plan)
  const a = await read($, activity)
  const bg = await backgroundNow($, now)
  const last = [...(await read($, rows))].reverse().find(r => r.state === 'final')
  let mood: MascotMood = 'sleep'
  let line = 'Idle · ready'
  const isUltraC = await read($, ultra)
  if (isWorking) {
    const m = measure(p, a, now)
    mood = isUltraC ? 'ultra' : 'run'
    line = [isUltraC ? '⚡ ULTRACODE' : '', short(await titleNow($, p), 50), m.total ? `step ${m.step} of ${m.total}` : '', `${m.pct}%`].filter(Boolean).join(' · ')
  } else if (bg.any) {
    mood = isUltraC ? 'ultra' : 'run'
    bgHist = await read($, jobHistory)
    const kb = bgKnown(bg, now, last?.answer ?? '')
    const what =
      kb?.label ??
      bg.renders[0]?.label ??
      bg.jobs.find(j => !isServer(j) && j.kind !== 'workflow')?.label ??
      bg.helpers[0]?.label ??
      bg.jobs[0]?.label ??
      (bg.wake ? `Claude checks back in ${ago(bg.wake - now)}` : 'Finishing in the background')
    line = [isUltraC ? '⚡ ULTRACODE' : '', `⏳ ${short(what, 50)}`, kb ? `${kb.pct}%` : '']
      .filter(Boolean)
      .join(' · ')
  } else if (last) {
    const justDone = last.outcome === 'done' && now - (last.finishedAt ?? 0) < VICTORY_MS
    mood = last.outcome === 'problem' ? 'tired' : justDone ? 'victory' : 'sleep'
    const head = last.outcome === 'problem' ? '✖ stopped on a problem' : last.outcome === 'paused' ? '⏸ paused' : `${justDone ? '🎉' : '✔'} finished`
    line = [head, last.summary ? short(last.summary, 90) : ''].filter(Boolean).join(' · ')
  }
  const critter =
    e.surface === 'terminal' ? (
      <Text size="heading" weight="regular">{T(mascotGlyph(mood, Math.floor(now / 1000)))}</Text>
    ) : (
      (() => {
        const { Svg } = $.ui.resolve(e as typeof e & { surface: 'desktop' })
        return <Svg source={mascotSvg(mood)} alt={mascotAlt(mood)} width={35} height={25} />
      })()
    )
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1} alignItems="center">
        {critter}
        <Text size="heading" weight="regular" color={last?.outcome === 'problem' && !isWorking ? 'error' : undefined} wrap="truncate-end">{T(oneLine(line))}</Text>
      </Box>
      {rest as never}
    </Box>
  )
}

// The band under the chat: the live card while Claude works, the end-of-run bar when idle,
// with the app's own band (Replay, ...) under it.
async function drawBand($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], isWorking: boolean, rest: unknown) {
  const { Box } = $.ui.resolve(e)
  const top = isWorking ? await drawLive($, e) : await drawReview($, e)
  const files = await read($, keyFiles)
  return (
    <Box flexDirection="column">
      {top}
      {files.length ? drawKeyFiles($, e, files) : null}
      {rest as never}
    </Box>
  )
}
