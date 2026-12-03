import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { T, detectLang, getLang, setLang } from './i18n.mjs'
import { BLUE, GREEN, RED, barSvg, claudeBarSvg, claudeMascotAlt, claudeMascotSvg, mascotAlt, mascotGlyph, mascotSvg } from './mascot.mjs'

export const PLAN_TOOL = 'mcp__ccd_turn__update_plan'
export const OWN_TOOL = 'mcp__progress-tracker__progress'
export const AGY_PLAN_TOOLS = new Set([PLAN_TOOL, 'mcp_progress-tracker_update_plan', 'mcp_progress-tracker_progress-tracker_update_plan', 'update_plan'])
export const AGY_OWN_TOOLS = new Set([OWN_TOOL, 'mcp_progress-tracker_progress', 'mcp_progress-tracker_progress-tracker_progress', 'progress'])
export const PLUGIN = 'progress-tracker'
export const STALL_MS = 10 * 60 * 1000
export const BG_STALL_MS = 15 * 60 * 1000
export const BIG_STREAK = 3
export const BG_MAX_MS = 3 * 3600000
export const VICTORY_MS = 60000

const FRIENDLY = {
  // Claude Code tool names
  Bash: 'running a command',
  PowerShell: 'running a command',
  Read: 'reading a file',
  Edit: 'editing a file',
  Write: 'writing a file',
  NotebookEdit: 'editing a file',
  Grep: 'searching files',
  Glob: 'searching files',
  Agent: 'a helper agent is working',
  WebSearch: 'searching the web',
  WebFetch: 'reading a web page',
  Skill: 'loading a skill',
  ToolSearch: 'loading tools',
  [PLAN_TOOL]: 'updating the plan',
  [OWN_TOOL]: 'updating progress',
  mcp__ccd_turn__wrap_up: 'wrapping up',
  // Antigravity native tool names
  run_command: 'running a command',
  read_file: 'reading a file',
  view_file: 'reading a file',
  edit_file: 'editing a file',
  write_file: 'writing a file',
  write_to_file: 'writing a file',
  code_search: 'searching files',
  grep_search: 'searching files',
  find_by_name: 'searching files',
  invoke_subagent: 'a helper agent is working',
  send_message: 'a helper agent is working',
  define_subagent: 'a helper agent is working',
  manage_subagents: 'a helper agent is working',
  swarm: 'a helper agent is working',
  run_workflow: 'running a command',
  search_web: 'searching the web',
  read_url_content: 'reading a web page',
  search_marketplace: 'loading tools',
  list_resources: 'loading tools',
  read_resource: 'reading a file',
  mcp_progress_tracker_progress: 'updating progress',
  'mcp_progress-tracker_progress': 'updating progress',
  progress: 'updating progress',
  'mcp_progress-tracker_update_plan': 'updating the plan',
  update_plan: 'updating the plan',
}

export const IMAGE_RE = /[A-Za-z]:[\\/][^"'\n|<>*?]+?\.(?:png|jpe?g|webp|gif)|\/[^"'\s|<>*?]+?\.(?:png|jpe?g|webp|gif)/gi
export const RENDER_RE = /(?:^|[\n;&|(])\s*(?:npx\s+|python3?\s+-m\s+)?(?:ffmpeg|aerender|remotion\s+render|hyperframes\s+render|blender\b[^\n]*\s-b\b)/i
export const NON_RENDER_FFMPEG_RE =
  /\bffmpeg\b[^\n]*(?:\s-(?:vframes|frames:v)\s+1\b|\s-f\s+null\b|\b(?:ebur128|volumedetect|silencedetect|showinfo|astats)\b)/i

export function isRenderCommand(cmd) {
  const s = String(cmd ?? '')
  if (!RENDER_RE.test(s)) return false
  if (/\bffmpeg\b/i.test(s) && NON_RENDER_FFMPEG_RE.test(s)) return false
  return true
}

export function oneLine(text) {
  return String(text ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function prettyModelName(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  const low = s.toLowerCase()
  if (low.includes('neon')) {
    const tier = low.includes('high') ? 'High' : low.includes('low') ? 'Low' : 'Medium'
    return `Neon ${tier}`
  }
  if (low.includes('hydrogen')) {
    const tier = low.includes('high') ? 'High' : low.includes('low') ? 'Low' : 'Medium'
    return `Hydrogen ${tier}`
  }
  if (low.includes('carbon')) {
    const tier = low.includes('high') ? 'High' : low.includes('low') ? 'Low' : 'Medium'
    return `Carbon ${tier}`
  }
  if (low.includes('flash-lite') || low.includes('flash_lite')) return 'Flash Lite'
  if (low.includes('flash')) return 'Flash'
  if (low.includes('opus')) return 'Opus'
  if (low.includes('sonnet')) return 'Sonnet'
  if (low.includes('haiku')) return 'Haiku'
  if (low.includes('fable')) return 'Fable'
  return short(s.replace(/^models\//i, '').replace(/^gemini-[\d.]+-/i, ''), 22)
}

export function formatTokens(n) {
  const v = Number(n) || 0
  if (v <= 0) return ''
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `${Math.round(v / 1_000)}k`
  return String(Math.round(v))
}

export const CLAUDE_TOOL_RE = /^(?:mcp_(?:antigravity-claude-settings_)?claude-local_ask_claude|mcp__claude-local__ask_claude|ask_claude)$/i
export const CLAUDE_CLI_RE = /\bclaude(?:\.exe)?\b[^\n]*(?:\s-p\b|\s--print\b|\s--output-format\b|\s--model\b)/i
export const CLAUDE_VICTORY_MS = 45000

export function parseClaudeCallMeta(tool, args = {}) {
  const cmd = str(args.command) || str(args.CommandLine)
  const cliModel = cmd.match(/--model\s+["']?([^\s"']+)/i)?.[1] || ''
  const cliMode = cmd.match(/--permission-mode\s+["']?([^\s"']+)/i)?.[1] || ''
  const cliPrompt = cmd.match(/(?:\s-p|\s--print)\s+["']([^"']+)["']/i)?.[1] || ''
  const model = str(args.model) || cliModel || 'claude'
  const mode = str(args.mode) || str(args.permissionMode) || cliMode || ''
  const label = short(
    oneLine(str(args.description) || str(args.toolSummary) || str(args.prompt) || str(args.Prompt) || str(args.task) || cliPrompt || 'Claude Code'),
    54,
  )
  return { model, mode, label }
}
export const BG_CAPABLE_TOOLS = new Set(['Bash', 'PowerShell', 'run_command', 'Monitor', 'Workflow', 'run_workflow'])
export const INTERNAL = new Set([
  PLAN_TOOL,
  OWN_TOOL,
  'mcp_progress-tracker_progress',
  'mcp_progress-tracker_update_plan',
  'progress',
  'update_plan',
  'mcp__ccd_turn__wrap_up',
  'TaskStop',
  'ToolSearch',
  'TaskOutput',
  'manage_task',
  'schedule',
  'ask_question',
])

export const OUT_EXT = 'mp4|mov|mkv|webm|avi|wav|mp3|m4a|flac|ogg|png|jpe?g|webp|gif|svg|psd|pdf|docx|pptx|xlsx|md|txt|srt|ass|vtt|csv|html|json|prproj|aep|blend'
export const OUT_RE = new RegExp(`[A-Za-z]:[\\\\/][^"'\\n|<>*?]+?\\.(?:${OUT_EXT})(?![\\w])|\\/[^"'\\s|<>*?]+?\\.(?:${OUT_EXT})(?![\\w])`, 'gi')
export const SCRATCH_RE = /[\\/](?:scratchpad|node_modules|\.git|__pycache__|cache|\.system_generated|\.user_uploaded|sidecar_data|plugin_data)[\\/]|[\\/]temp[\\/]claude[\\/]|[\\/](?:\.claude|\.gemini)[\\/](?:projects|plugins|dev-mods|debug|config|antigravity)[\\/]|progress-tracker-[\w-]+\.(?:json|log)|progress-card\.html$/i

export const KIND_ICON = { video: '🎬', image: '🖼', audio: '🔊', doc: '📄', file: '📦' }
export const KIND_NAME = {
  video: ['video', 'videos'],
  image: ['image', 'images'],
  audio: ['sound', 'sounds'],
  doc: ['document', 'documents'],
  file: ['file', 'files'],
}

export const SERVER_RE = /\b(receiver|server|serve|listen(?:er|ing)?|http\.server|uvicorn|flask|webhook|dev server)\b/i
export const isServer = j => Boolean(j?.server) || SERVER_RE.test(String(j?.label ?? ''))
export const SERVER_RESTART_RE = /stopped due to server restart|subagents and background tasks have been stopped/i
export const isServerRestartNotice = text => SERVER_RESTART_RE.test(String(text ?? ''))

// "Render final v9b" and "Render final v10" are the same kind of job.
export const jobKey = label =>
  String(label ?? '')
    .toLowerCase()
    .replace(/\bv\d+[a-z]?\b/g, 'v#')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()

// The file a command writes: -o/--out/--output X, else the last media path in it.
export function targetOf(cmd) {
  const s = String(cmd ?? '')
  const m = s.match(/(?:\s-o|--out(?:put)?(?:[-_]?(?:file|path))?)[=\s]+("[^"]+"|'[^']+'|\S+)/i)
  const media = [
    ...s.matchAll(
      /("[^"]+\.(?:mp4|mov|mkv|webm|wav|mp3|png|gif)"|'[^']+\.(?:mp4|mov|mkv|webm|wav|mp3|png|gif)'|[^\s"']+\.(?:mp4|mov|mkv|webm|wav|mp3|png|gif))/gi,
    ),
  ]
  const raw = m?.[1] ?? media[media.length - 1]?.[1] ?? ''
  const clean = raw.replace(/^["']|["']$/g, '')
  if (!clean || /[$%]|[<>|*?]|^\d+$/.test(clean)) return ''
  return clean
}

export const sizeText = b =>
  b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} KB`

export function unwrapToolCall(rawTool, rawArgs = {}) {
  let tool = String(rawTool ?? '')
  let args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {}
  if (tool === 'call_mcp_tool') {
    const serverName = str(args.ServerName)
    const innerName = str(args.ToolName)
    let innerArgs = args.Arguments ?? {}
    if (typeof innerArgs === 'string') {
      try {
        innerArgs = JSON.parse(innerArgs)
      } catch {
        innerArgs = {}
      }
    }
    if (innerName) {
      if (serverName.includes('progress-tracker') || innerName === 'progress' || innerName === 'update_plan') {
        tool = innerName
      } else if (serverName) {
        tool = `mcp_${serverName}_${innerName}`
      } else {
        tool = innerName
      }
      args = innerArgs && typeof innerArgs === 'object' ? innerArgs : {}
    }
  }
  return { tool, args }
}

export function friendly(tool) {
  const t = String(tool ?? '')
  if (FRIENDLY[t]) return FRIENDLY[t]
  if (CLAUDE_TOOL_RE.test(t) || /claude[-_]local/i.test(t)) return 'asking Claude'
  if (/aftereffects/i.test(t)) return 'working in After Effects'
  if (/blender/i.test(t)) return 'working in Blender'
  if (/codex/i.test(t)) return 'consulting Codex'
  if (t.startsWith('mcp__Claude_Browser') || t.startsWith('mcp__claude-in-chrome') || t.startsWith('browser_')) return 'using the browser'
  if (t.startsWith('mcp__')) return (t.split('__').pop() ?? t).replace(/[_-]/g, ' ')
  if (t.startsWith('mcp_')) return (t.split('_').slice(2).join(' ') || t).replace(/[_-]/g, ' ')
  return t
}

export function str(v) {
  if (typeof v !== 'string') return ''
  const s = v.trim()
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return String(JSON.parse(s))
    } catch {
      return s.slice(1, -1)
    }
  }
  return v
}

export function short(s, n) {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

// A raw command made readable: drop the leading "cd <folder> &&", keep the program and its main file.
export function plainCmd(cmd) {
  let c = String(cmd ?? '')
    .replace(/^\s*(?:cd|Set-Location|pushd)\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/i, '')
    .split(/\r?\n|&&|\|/)[0]
    .trim()
  c = c.replace(/(["'])([^"']*[\\/])([^"'\\/]*)\1/g, '$3').replace(/(?:[A-Za-z]:)?(?:[^\s"'\\/]*[\\/])+([^\s"'\\/]+)/g, '$1')
  return c
}

export function shortFilePathLabel(rawPath) {
  const p = String(rawPath ?? '').trim()
  if (!p) return ''
  const parts = p.split(/[\\/]/).filter(Boolean)
  const base = parts[parts.length - 1] ?? ''
  const parent = parts.length >= 2 ? parts[parts.length - 2] : ''
  if (!parent) return base
  if (
    /^(?:SKILL|RESUME|README|CLAUDE|AGENTS|STATE|PROGRESS|PLAYBOOK|METHOD)\.md$/i.test(base) ||
    /^(?:index|main|server|package|plugin)\.[a-z0-9]+$/i.test(base) ||
    /^(?:f_|frame_?|shot_?|img_?|step_?)?\d{2,6}\.(?:png|jpe?g|webp|gif)$/i.test(base)
  ) {
    return `${parent}/${base}`
  }
  return base
}

export function friendlyToolAction(tool, e = {}) {
  const t = String(tool ?? '')
  if (t === 'Read' || t === 'read_file' || t === 'view_file') {
    const p = str(e.file_path) || str(e.notebook_path) || str(e.Path) || str(e.TargetFile) || str(e.AbsolutePath)
    if (/[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i.test(p)) return 'loading a skill'
    if (/[\\/]\.gemini[\\/]antigravity[\\/]mcp[\\/][^\\/]+[\\/][^\\/]+\.json$/i.test(p)) return 'loading tools'
    if (/\.(?:png|jpe?g|webp|gif)$/i.test(p)) return 'inspecting image'
  }
  return friendly(t)
}

export function detailOf(tool, e = {}) {
  const t = String(tool ?? '')
  if (t === 'Bash' || t === 'PowerShell' || t === 'run_command') {
    const desc = str(e.description) || str(e.toolSummary)
    const cmd = str(e.command) || str(e.CommandLine)
    return short(desc || plainCmd(cmd), 90)
  }
  if (t === 'Read' || t === 'Write' || t === 'Edit' || t === 'NotebookEdit' || t === 'read_file' || t === 'write_file' || t === 'edit_file' || t === 'view_file' || t === 'write_to_file') {
    const p = str(e.file_path) || str(e.notebook_path) || str(e.Path) || str(e.TargetFile) || str(e.AbsolutePath)
    const skillMatch = p.match(/[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i)
    if (skillMatch?.[1] && (t === 'Read' || t === 'read_file' || t === 'view_file')) {
      return short(skillMatch[1], 90)
    }
    const mcpSchemaMatch = p.match(/[\\/]\.gemini[\\/]antigravity[\\/]mcp[\\/]([^\\/]+)[\\/]([^\\/]+)\.json$/i)
    if (mcpSchemaMatch && (t === 'Read' || t === 'read_file' || t === 'view_file')) {
      const srv = mcpSchemaMatch[1].split('_').pop() || mcpSchemaMatch[1]
      return short(`${srv}/${mcpSchemaMatch[2]}`, 90)
    }
    const label = shortFilePathLabel(p)
    const sLine = e.StartLine ?? e.offset
    const eLine = e.EndLine ?? (e.limit && sLine ? Number(sLine) + Number(e.limit) : undefined)
    const range = sLine !== undefined && eLine !== undefined ? ` (L${sLine}–${eLine})` : sLine !== undefined ? ` (L${sLine}+)` : ''
    return short(`${label}${range}`, 90)
  }
  if (t === 'Grep' || t === 'Glob' || t === 'code_search' || t === 'grep_search' || t === 'find_by_name') {
    return short(str(e.pattern) || str(e.Query) || str(e.Pattern), 90)
  }
  if (t === 'Agent' || t === 'invoke_subagent') {
    if (str(e.TypeName) === 'browser') return short(str(e.Role) || str(e.Prompt), 90)
    return short(str(e.description) || str(e.Role) || str(e.Prompt), 90)
  }
  if (t === 'swarm') {
    return short([str(e.action), str(e.name), str(e.title)].filter(Boolean).join(' '), 90)
  }
  if (t === 'WebSearch' || t === 'search_web') {
    return short(str(e.query) || str(e.Query), 90)
  }
  if (AGY_OWN_TOOLS.has(t)) {
    return short(str(e.note), 90)
  }
  if (t.startsWith('mcp_')) {
    if (/claude[-_]local/i.test(t)) {
      return short(oneLine(str(e.description) || str(e.toolSummary) || str(e.prompt) || str(e.task)), 90)
    }
    const mcpDetail = str(e.script) || str(e.toolSummary) || str(e.description) || str(e.query) || (e.code ? 'live scene script' : '')
    return short(mcpDetail, 90)
  }
  return short(str(e.toolSummary) || str(e.description), 90)
}

export function plainLine(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[Progress Tracker\]\(sidecar:\/\/[^)]*\)/gi, ' ')
    .replace(/[*`#>]/g, '')
    .replace(/(^|[\s(])_+|_+([\s).,!?:;]|$)/g, '$1$2')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

// The essential: the first sentence of a text, kept short (skips code blocks, tables, mode tags and headings).
export function firstSentence(text) {
  const s = String(text ?? '')
  const prose = s
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/<agent-embed[^>]*>[\s\S]*?<\/agent-embed>/gi, '\n')
    .split('\n')
    .map(l => l.trim().replace(/^(?:\*\*)?Thinking\s*&\s*Current\s*Action(?:\*\*)?\s*:\s*/i, '').trim())
    .filter(
      l =>
        l &&
        !l.startsWith('|') &&
        !/^#{1,6}\s/.test(l) &&
        !/^[-=:| ]{3,}$/.test(l) &&
        !/^(?:\*\*)?Mode\s*:\s*(?:REMY|YOUTUBE|WORK)\b.*$/i.test(l),
    )
    .join('\n')
  const one = plainLine(prose.split('\n')[0] || s)
  const cut = one.match(/^.{20,}?[.!?](?=\s|$)/)
  return short(cut ? cut[0] : one, 200)
}

// Extract user request body if wrapped in <USER_REQUEST>...</USER_REQUEST>
export function extractUserRequest(text) {
  const s = String(text ?? '')
  const m = s.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i)
  return m ? m[1].trim() : s
}

// The task in one sentence, from the user's request, short enough for the card title.
export function taskOf(text, n = 60) {
  const raw = extractUserRequest(text)
  const clean = raw
    .replace(/<([a-z_-]+)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[Image[^\]]*\]/gi, ' ')
    .replace(/\[file\s+"[^"]*"[^\]]*\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return ''
  let one = firstSentence(clean)
    .replace(/^(ok(ay)?|hey|hi|so|also|and|please)[,\s]+/i, '')
    .replace(/[.!?]+$/, '')
  if (!one) return ''
  one = one[0].toUpperCase() + one.slice(1)
  if (one.length <= n) return one
  const cut = one.slice(0, n - 1)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > n / 2 ? cut.slice(0, sp) : cut).replace(/[,;:\s]+$/, '')}…`
}

export function kindOf(tool, args = {}) {
  const t = String(tool ?? '')
  if (INTERNAL.has(t)) return 'internal'
  if (t === 'Bash' || t === 'PowerShell' || t === 'run_command') return 'command'
  if (t === 'Read' || t === 'read_file' || t === 'view_file') {
    const p = str(args.file_path) || str(args.notebook_path) || str(args.Path) || str(args.TargetFile) || str(args.AbsolutePath)
    if (/[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i.test(p)) return 'skill'
    if (/[\\/]\.gemini[\\/]antigravity[\\/]mcp[\\/][^\\/]+[\\/][^\\/]+\.json$/i.test(p)) return 'internal'
    return 'read'
  }
  if (t === 'Edit' || t === 'Write' || t === 'NotebookEdit' || t === 'edit_file' || t === 'write_file' || t === 'write_to_file') return 'edit'
  if (t === 'Grep' || t === 'Glob' || t === 'code_search' || t === 'grep_search' || t === 'find_by_name') return 'search'
  if (t.startsWith('mcp__Claude_Browser') || t.startsWith('mcp__claude-in-chrome') || t.startsWith('browser_') || (t === 'invoke_subagent' && str(args.TypeName) === 'browser')) return 'browser'
  if (t === 'WebSearch' || t === 'WebFetch' || t === 'search_web' || t === 'read_url_content') return 'web'
  if (t === 'Agent' || t === 'invoke_subagent' || t === 'swarm') return 'agent'
  if (t === 'Skill') return 'skill'
  return 'other'
}

const PHRASES = [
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

export function summarize(entries) {
  const parts = PHRASES.map(([kind, one, many]) => {
    const n = entries.filter(x => x.kind === kind).length
    return n === 0 ? '' : n === 1 ? one : many.replace('#', String(n))
  }).filter(Boolean)
  if (parts.length === 0) return ''
  const text = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

export function isStatus(v) {
  return v === 'pending' || v === 'in_progress' || v === 'completed'
}

export function applyPlanCall(steps, e = {}) {
  // Support state object passed directly as first arg (e.g. applyPlanCall(state, args))
  if (steps && !Array.isArray(steps) && typeof steps === 'object' && steps.plan) {
    const st = steps
    const nextSteps = applyPlanCall(st.plan.steps, e)
    st.plan = {
      ...st.plan,
      project: str(e.explanation) || str(e.title) || str(e.project) || st.plan.project,
      steps: nextSteps,
      updatedAt: Date.now(),
    }
    return nextSteps
  }

  const rawItems = e.items ?? e.plan ?? e.steps
  let next = (steps ?? []).map(s => {
    const txt = s.content ?? s.text ?? s.step ?? ''
    return { ...s, content: txt, text: txt }
  })
  if (Array.isArray(rawItems)) {
    if (rawItems.every(i => typeof i === 'string')) {
      next = rawItems.map(s => {
        const key = s.trim().toLowerCase()
        const prev = next.find(p => p.content.trim().toLowerCase() === key)
        return {
          content: s,
          text: s,
          status: prev?.status && isStatus(prev.status) ? prev.status : 'pending',
        }
      })
    } else {
      next = rawItems
        .filter(i => typeof i === 'object' && i !== null && (typeof i.content === 'string' || typeof i.step === 'string' || typeof i.text === 'string'))
        .map(i => {
          const txt = i.content ?? i.text ?? i.step
          return {
            content: txt,
            text: txt,
            status: isStatus(i.status) ? i.status : 'pending',
          }
        })
    }
  }
  const set = (i, status) => {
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
  } else if (typeof e.done === 'number') {
    for (let i = 0; i < e.done; i++) set(i, 'completed')
    if (typeof e.doing !== 'number' && typeof e.start !== 'number' && next[e.done]) {
      set(e.done, 'in_progress')
    }
  }
  const startIdx = typeof e.start === 'number' ? e.start : typeof e.doing === 'number' ? e.doing : undefined
  if (typeof startIdx === 'number' && next[startIdx - 1]) {
    if (typeof e.done !== 'number' && !Array.isArray(e.done)) {
      for (let i = 0; i < startIdx - 1; i++) set(i, 'completed')
    }
    next = next.map(s => (s.status === 'in_progress' ? { ...s, status: 'pending' } : s))
    set(startIdx - 1, 'in_progress')
  }
  return next
}

export function measure(p, a, now) {
  const steps = p?.steps ?? []
  const total = steps.length
  const done = steps.filter(s => s.status === 'completed').length
  const cur = steps.find(s => s.status === 'in_progress')
  const calls = a?.stepKey === (cur?.content ?? '') ? (a?.stepCalls ?? 0) : 0
  const partial = 0.9 * (1 - Math.exp(-calls / 10))
  const pct = total ? Math.min(100, Math.round(((done + (cur ? partial : 0)) / total) * 100)) : Math.round(partial * 100)
  const durations = a?.stepDurations ?? []
  let eta = ''
  if (total && done < total && durations.length) {
    const avg = durations.reduce((x, y) => x + y, 0) / durations.length
    const inStep = cur && a?.stepStartedAt ? now - a.stepStartedAt : 0
    const left = Math.max(0, avg * (total - done) - inStep)
    if (avg >= 5000) eta = total - done <= 1 && left < 30000 ? 'almost done' : left < 30000 ? '' : `~${ago(left)} left`
  }
  return { total, done, pct, step: Math.min(done + 1, total), eta }
}

export function bigProblem(a, bad, now) {
  const waitingOnUser = a?.lastAction === 'waiting for your answer' || a?.lastAction === 'waiting for you'
  const stalled = Boolean(a?.isWorking && !waitingOnUser && a?.lastAt > 0 && now - a.lastAt > STALL_MS)
  const isBig = Boolean(stalled || (bad !== null && bad !== undefined && (bad.big === true || (a?.failStreak ?? 0) >= BIG_STREAK)))
  return { isBig, stalled }
}

export function parseProgress(text) {
  const s = String(text ?? '')
  const tail = s.slice(-4000)
  const lines = tail
    .split(/[\r\n]+/)
    .map(x => x.trim())
    .filter(Boolean)
  const line = short(lines[lines.length - 1] ?? '', 90)
  let best = {}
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
    const secs = (h, m, x) => Number(h) * 3600 + Number(m) * 60 + Number(x)
    const d = s.slice(0, 20000).match(/Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/)
    const ts = [...tail.matchAll(/(?:out_)?time=\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g)]
    const t = ts[ts.length - 1]
    if (d && t) {
      const total = Math.round(secs(d[1], d[2], d[3]))
      const done = Math.min(total, Math.round(secs(t[1], t[2], t[3])))
      if (total > 0) best = { done, total }
    }
  }
  if (best.total === undefined) {
    for (const m of tail.matchAll(/frame[=:\s]+(\d+)/gi)) best = { done: Number(m[1]) }
  }
  return { ...best, line }
}

export function workflowAgents(j, helpers) {
  return (helpers ?? []).filter(a => a.startedAt >= j.startedAt - 15000)
}

export function workflowDetail(j, helpers, now = Date.now()) {
  const mine = workflowAgents(j, helpers)
  const running = mine.filter(a => a.status === 'running').sort((x, y) => y.lastAt - x.lastAt)
  const done = mine.length - running.length
  if (!mine.length) {
    return now - j.startedAt < 90000
      ? 'Starting its agents.'
      : 'Its agents are at work; their details were not followed (started before this card).'
  }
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

export function endedTaskIds(text) {
  const s = String(text ?? '')
  const ids = []
  // Claude Code <task-notification>
  for (const m of s.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)) {
    const body = m[1] ?? ''
    const id = body.match(/<task-id>\s*([^<\s]+)\s*<\/task-id>/)?.[1]
    const status = body.match(/<status>\s*([^<\s]+)\s*<\/status>/)?.[1] ?? 'completed'
    if (id && status !== 'running') ids.push(id)
  }
  // Antigravity <SYSTEM_MESSAGE> task completion/cancellation notifications
  for (const m of s.matchAll(/Task id "([^"]+)"\s+(?:completed|was canceled|failed|finished)/gi)) {
    if (m[1]) {
      ids.push(m[1])
      const shortId = m[1].split('/').pop()
      if (shortId) ids.push(shortId)
    }
  }
  return ids
}

export function pathKey(path) {
  return String(path ?? '').trim().replace(/\\/g, '/').toLowerCase()
}

export function mergePaths(fresh, list) {
  const seen = new Set()
  return [...(fresh ?? []), ...(list ?? [])].filter(x => {
    const k = pathKey(x)
    if (!k || seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export function outputKind(path) {
  const ext = (String(path ?? '').split('.').pop() ?? '').toLowerCase()
  if (/^(mp4|mov|mkv|webm|avi|prproj|aep|blend)$/.test(ext)) return 'video'
  if (/^(png|jpe?g|webp|gif|svg|psd)$/.test(ext)) return 'image'
  if (/^(wav|mp3|m4a|flac|ogg)$/.test(ext)) return 'audio'
  if (/^(pdf|docx|pptx|xlsx|md|txt|srt|ass|vtt|csv|html)$/.test(ext)) return 'doc'
  return 'file'
}

export function outputsLine(outs) {
  const order = ['video', 'image', 'audio', 'doc', 'file']
  return order
    .map(k => [k, (outs ?? []).filter(o => o.kind === k).length])
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${KIND_NAME[k][n === 1 ? 0 : 1]}`)
    .join(' · ')
}

export function median(v) {
  const a = [...(v ?? [])].sort((p, q) => p - q)
  return a.length ? a[Math.floor(a.length / 2)] : 0
}

export function helperEstimate(x, hist, now) {
  const ran = now - x.startedAt
  if (x.planTotal) {
    const pct = Math.min(99, Math.round((((x.planDone ?? 0) + 0.5) / x.planTotal) * 100))
    return {
      pct,
      left: pct >= 5 ? `about ${ago((ran * (100 - pct)) / pct)} left` : '',
      how: `step ${Math.min((x.planDone ?? 0) + 1, x.planTotal)}/${x.planTotal}`,
    }
  }
  const usual = Math.max(10, median((hist ?? []).map(h => h.calls)) || 30)
  const usualMs = median((hist ?? []).map(h => h.ms))
  const r = x.calls / usual
  const pct = Math.round(r < 0.9 ? r * 100 : 90 + 5 * (1 - Math.exp(-(r - 0.9) * 3)))
  const byRate = pct >= 5 ? (ran * (100 - pct)) / pct : 0
  const byTime = usualMs ? Math.max(0, usualMs - ran) : 0
  const leftMs = byTime && byRate ? (byTime + byRate) / 2 : byRate || byTime
  return {
    pct,
    left: leftMs > 20000 ? `about ${ago(leftMs)} left` : pct >= 5 ? 'almost done' : '',
    how: `estimate: helpers usually take ~${usual} actions`,
  }
}

export function agentPct(x) {
  return x.status === 'running' ? Math.round(90 * (1 - Math.exp(-x.calls / 15))) : 100
}

export function clockTime(text, from) {
  const m = String(text ?? '').match(/\b(?:at|until|till|by|à|vers)\s*(\d{1,2})[:h](\d{2})\b/i)
  if (!m) return 0
  const d = new Date(from)
  d.setHours(Number(m[1]), Number(m[2]), 0, 0)
  let t = d.getTime()
  if (t < from - 60000) t += 86400000
  return t
}

export function jobTiming(text, start) {
  const sText = String(text ?? '')
  if (SERVER_RE.test(sText)) return { server: true }
  const unit = u => (/^h/i.test(u ?? '') ? 3600 : /^m/i.test(u ?? '') ? 60 : 1)
  const s =
    sText.match(/\bsleep\s+(\d+(?:\.\d+)?)\s*(s|m|h)?\b/i) ??
    sText.match(/Start-Sleep\s+(?:-s(?:econds)?\s+)?(\d+)/i) ??
    sText.match(/\btimeout\s+(?:\/t\s+)?(\d+)\b/i)
  if (s) {
    const mins = sText.match(/Start-Sleep\s+-m(?:inutes)?\s+(\d+)/i)
    const secs = mins ? Number(mins[1]) * 60 : Number(s[1]) * (s[0].toLowerCase().startsWith('sleep') ? unit(s[2]) : 1)
    if (secs >= 5) return { endsAt: start + secs * 1000 }
  }
  const at = clockTime(sText, start)
  return at ? { endsAt: at } : {}
}

export function hhmm(t) {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function isSameBgRender(r, j) {
  if (!r || !j) return false
  if (r.linkedBgId && r.linkedBgId === j.id) return true
  if (r.logPath && j.outputPath && pathKey(r.logPath) === pathKey(j.outputPath)) return true
  if (!isServer(j) && j.kind === 'job') {
    if (r.total > 0 && j.total > 0 && r.total === j.total) return true
    if (!r.logPath && Math.abs((r.startedAt || 0) - (j.startedAt || 0)) <= 60000) return true
  }
  return false
}

export function renderPct(r, now) {
  if (r.status !== 'running') return 100
  if (r.total > 0) return Math.min(99, Math.round((r.done / r.total) * 100))
  return Math.round(90 * (1 - Math.exp(-(now - r.startedAt) / 120000)))
}

export function bgKnown(bg, now, said = '', bgHist = []) {
  const linkedJobIds = new Set()
  const knownCandidates = []
  for (const r of bg.renders) {
    const linked = bg.jobs.find(j => isSameBgRender(r, j))
    if (linked) linkedJobIds.add(linked.id)
    const total = (linked?.total ?? 0) > 0 ? linked.total : r.total
    const done = Math.max(r.done ?? 0, linked?.done ?? 0)
    if (total > 0) {
      const pct = Math.min(99, Math.round((done / total) * 100))
      knownCandidates.push({
        pct,
        done,
        label: r.label,
        startedAt: Math.min(r.startedAt || now, linked?.startedAt || now),
        endsAt: 0,
      })
    }
  }
  for (const j of bg.jobs) {
    if (linkedJobIds.has(j.id)) continue
    if ((j.total ?? 0) > 0) {
      const done = j.done ?? 0
      const pct = Math.min(99, Math.round((done / (j.total ?? 1)) * 100))
      knownCandidates.push({ pct, done, label: j.label, startedAt: j.startedAt, endsAt: 0 })
    }
  }
  knownCandidates.sort((a, b) => b.pct - a.pct || b.done - a.done)
  const bestKnown = knownCandidates[0]
  const timed = bg.jobs
    .filter(x => !isServer(x) && x.kind !== 'workflow')
    .map(x => ({
      x,
      endsAt: x.endsAt || (/\b(wait|until|reset|timer|sleep|cooldown)\b/i.test(x.label) ? clockTime(said, x.startedAt) : 0),
    }))
    .find(o => o.endsAt > o.x.startedAt)
  const learned = bg.jobs
    .filter(x => !isServer(x) && x.kind === 'job' && !x.total)
    .map(x => {
      const matches = (bgHist ?? []).filter(h => h.key === jobKey(x.label)).map(h => h.ms)
      return { x, ms: median(matches), count: matches.length }
    })
    .find(o => o.ms > 0)
  const pick = bestKnown
    ? bestKnown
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
              count: learned.count,
              guess: true,
            }
          : undefined
  if (!pick) return undefined
  if ('guess' in pick) {
    const over = now > pick.endsAt
    const runNote = `based on ${pick.count} past run${pick.count === 1 ? '' : 's'}`
    return {
      pct: pick.pct,
      label: pick.label,
      left: over
        ? `longer than usual (past runs ~${ago(pick.endsAt - pick.startedAt)}, ${runNote})`
        : `about ${ago(pick.endsAt - now)} left (from past runs · ${runNote})`,
      guess: true,
    }
  }
  const ran = now - pick.startedAt
  const left = pick.endsAt
    ? now > pick.endsAt
      ? `late (~${hhmm(pick.endsAt)})`
      : `about ${ago(Math.max(0, pick.endsAt - now))} left (at ${hhmm(pick.endsAt)})`
    : pick.pct >= 3 && ran > 0
      ? `about ${ago((ran * (100 - pick.pct)) / pick.pct)} left`
      : ''
  return { pct: pick.pct, label: pick.label, left }
}

// ---------------------------------------------------------------------------
// State Model & Transitions
// ---------------------------------------------------------------------------

export function createInitialState() {
  return {
    plan: { project: '', steps: [], note: '', updatedAt: 0 },
    activity: {
      isWorking: false,
      lastAction: '',
      lastAt: 0,
      turnAt: 0,
      calls: 0,
      turnId: '',
      stepKey: '',
      stepCalls: 0,
      stepStartedAt: 0,
      stepDurations: [],
      failStreak: 0,
      hiccups: 0,
    },
    tick: 0,
    log: [],
    issue: null,
    pictures: [],
    renders: [],
    rows: [],
    agents: [],
    skills: [],
    telemetry: {
      model: '',
      rawModel: '',
      contextTokens: 0,
      totalOutputTokens: 0,
      cacheHitPct: 0,
      totalCalls: 0,
    },
    jobHistory: [],
    helperHistory: [],
    focus: '',
    outputs: [],
    keyFiles: [],
    outputsOpen: false,
    bgJobs: [],
    claudeRuns: [],
    claudeHistory: [],
    claudeExpanded: false,
    agyDelegations: [],
    _claudeLiveMtime: 0,
    _claudeSessionMtime: 0,
    _agyLiveMtime: 0,
    wakeAt: 0,
    lang: 'en',
    ultra: false,
    reviewOpen: false,
    reviewHidden: false,
    expanded: false,
    lastSyncedStepIndex: -1,
  }
}

export function resetRequestState(state) {
  state.log = []
  state.renders = []
  state.pictures = []
  state.outputs = []
  state.outputsOpen = false
  state.agents = []
  state.claudeRuns = (state.claudeRuns ?? []).filter(r => r.source === 'session' || r.source === 'bridge')
  state._claudeLiveMtime = 0
  state._claudeSessionMtime = 0
  state._agyLiveMtime = 0
  state.expanded = false
  state.focus = ''
  state.reviewOpen = false
  state.reviewHidden = false
}

export function titleNowFromState(state) {
  const p = state.plan
  if (p.project) return p.project
  if (typeof state.title === 'string' && state.title) return state.title
  const cur = p.steps.find(s => s.status === 'in_progress')?.content
  if (cur) return cur
  const said = [...state.log].reverse().find(x => x.kind === 'note' && !x.agent)?.detail
  if (said) return firstSentence(said)
  if (p.note) return p.note
  const job = state.renders.find(r => r.status !== 'done' && r.status !== 'failed')?.label
  if (job) return `Rendering ${job}`
  return 'Working on your request'
}

export function backgroundNowFromState(state, now = Date.now()) {
  const jobs = (state.bgJobs ?? []).filter(j => now - j.startedAt < BG_MAX_MS)
  const helpers = (state.agents ?? [])
    .filter(a => a.status === 'running' && now - a.lastAt < BG_MAX_MS)
    .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0))
  const jobsR = (state.renders ?? []).filter(r => r.status === 'running' && now - r.startedAt < BG_MAX_MS)
  const wake = state.wakeAt > now ? state.wakeAt : 0
  return {
    jobs,
    helpers,
    renders: jobsR,
    wake,
    any: jobs.length + helpers.length + jobsR.length > 0 || wake > now,
  }
}

export function statusLineFromState(state, now = Date.now()) {
  const m = measure(state.plan, state.activity, now)
  const { isBig } = bigProblem(state.activity, state.issue, now)
  const st =
    isBig && state.issue
      ? `problem: ${state.issue.title}`
      : state.activity.isWorking
        ? `working: ${state.activity.lastAction || 'thinking'}`
        : 'idle'
  return [m.total ? `${m.done}/${m.total}` : '', st].filter(Boolean).join(' · ')
}

export function placeLiveInState(state, turnId, index, now, closeAs) {
  const id = `run-${turnId}-${index}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
  const closed = (state.rows ?? []).map(r => (r.state === 'live' ? { ...r, ...closeAs, took: now - r.startedAt } : r))
  if (closed.some(r => r.id === id)) {
    state.rows = closed
    return
  }
  state.rows = [
    ...closed,
    { id, turnId, state: 'live', title: '', startedAt: now, took: 0, outcome: '', done: 0, total: 0, hiccups: 0 },
  ].slice(-80)
}

export function clearEndedInState(state, text, now = Date.now()) {
  if (isServerRestartNotice(text)) {
    state.bgJobs = []
    state.wakeAt = 0
    const stopRunningRender = r =>
      r.status === 'running'
        ? { ...r, status: r.total > 0 && (r.done ?? 0) >= r.total ? 'done' : 'stopped', endedAt: now }
        : r
    if (Array.isArray(state.renders) && state.renders.length) {
      state.renders = state.renders.map(stopRunningRender)
    }
    if (Array.isArray(state._directPlan?.renders) && state._directPlan.renders.length) {
      state._directPlan.renders = state._directPlan.renders.map(stopRunningRender)
    }
    if (Array.isArray(state.agents) && state.agents.length) {
      state.agents = state.agents.map(a => (a.status === 'running' ? { ...a, status: 'done', endedAt: now } : a))
    }
    return
  }
  const ids = endedTaskIds(text)
  if (!ids.length) return
  const endingJobs = (state.bgJobs ?? []).filter(j => ids.includes(j.id))
  const ended = endingJobs.filter(
    j => !isServer(j) && j.kind === 'job' && !j.endsAt && now - j.startedAt >= 5000,
  )
  if (ended.length) {
    state.jobHistory = [...(state.jobHistory ?? []), ...ended.map(j => ({ key: jobKey(j.label), ms: now - j.startedAt }))].slice(-60)
  }
  state.bgJobs = (state.bgJobs ?? []).filter(j => !ids.includes(j.id))

  // Complete any manual renders linked to the ended background jobs (or orphaned with no logPath when all bgJobs end)
  const markEndedRender = r => {
    if (r.status !== 'running') return r
    const matched =
      (r.linkedBgId && ids.includes(r.linkedBgId)) ||
      endingJobs.some(j => isSameBgRender(r, j)) ||
      ((state.bgJobs ?? []).length === 0 && !r.logPath && r.startedAt <= now + 5000)
    return matched ? { ...r, status: 'done', endedAt: now, done: r.total || r.done } : r
  }
  if (Array.isArray(state.renders) && state.renders.length) {
    state.renders = state.renders.map(markEndedRender)
  }
  if (Array.isArray(state._directPlan?.renders) && state._directPlan.renders.length) {
    state._directPlan.renders = state._directPlan.renders.map(markEndedRender)
  }

  // Also mark any matching background helper agents as done
  let agentEnded = false
  state.agents = (state.agents ?? []).map(a => {
    if (ids.includes(a.id) && a.status === 'running') {
      agentEnded = true
      return { ...a, status: 'done', endedAt: now }
    }
    return a
  })
  // If all agents of a Skill-launched workflow are now done, clear that workflow job
  if (agentEnded) {
    const anyRunningAgent = (state.agents ?? []).some(a => a.status === 'running')
    if (!anyRunningAgent) {
      state.bgJobs = (state.bgJobs ?? []).filter(j => !j.id.startsWith('wf-'))
    }
  }
}

function defaultStat(path) {
  try {
    const s = statSync(path)
    return { kind: s.isDirectory() ? 'directory' : 'file', size: s.size, mtimeMs: s.mtimeMs }
  } catch {
    return null
  }
}

function defaultRead(path) {
  try {
    return readFileSync(path, 'utf-8')
  } catch {
    return null
  }
}

export function normalizeOsPath(p) {
  const s = String(p ?? '').trim()
  if (process.platform === 'win32' && /^[A-Za-z]:[\\/]/.test(s)) {
    return s.replace(/\//g, '\\')
  }
  return s
}

export function isDismissedFileAt(state, path, at = 0) {
  const k = pathKey(path)
  if (!k) return false
  const disAt = Math.max(Number(state?._clearedPinsAt) || 0, Number(state?._unpinned?.[k]) || 0)
  return disAt > 0 && (Number(at) || 0) <= disAt
}

export function filterDismissedFiles(items, state) {
  return (items ?? []).filter(x => x && x.path && !isDismissedFileAt(state, x.path, x.at))
}

export function unpinFileInState(state, target, now = Date.now()) {
  const raw = String(target ?? '').trim()
  if (!raw) return state
  if (raw === '*') {
    state._clearedPinsAt = now
    state.keyFiles = []
    return state
  }
  const k = pathKey(raw)
  const lower = raw.toLowerCase()
  if (k) {
    state._unpinned = { ...(state._unpinned ?? {}), [k]: now }
  }
  state.keyFiles = (state.keyFiles ?? []).filter(
    x => pathKey(x.path) !== k && String(x.label ?? '').toLowerCase() !== lower,
  )
  state.outputs = (state.outputs ?? []).filter(x => pathKey(x.path) !== k)
  return state
}

export function formatTailPath(rawPath, isDir = false, maxChars = 50) {
  const pNorm = normalizeOsPath(rawPath).replace(/[\\/]+$/, '')
  if (!pNorm) return ''
  if (pNorm.length <= maxChars) return pNorm
  const sep = pNorm.includes('\\') ? '\\' : '/'
  const parts = pNorm.split(/[\\/]+/).filter(Boolean)
  if (parts.length <= 2) return pNorm
  const keepCount = isDir ? Math.min(2, parts.length) : Math.min(3, parts.length)
  let tail = parts.slice(-keepCount).join(sep)
  if (tail.length > maxChars - 2 && parts.length >= 2) {
    tail = parts.slice(-2).join(sep)
  }
  if (tail.length > maxChars - 2) {
    const last = parts[parts.length - 1]
    return `…${sep}${last.slice(-(maxChars - 3))}`
  }
  return `…${sep}${tail}`
}

export function fileBadgeInfo(rawPath, isDir = false) {
  if (isDir) return { kind: 'folder', badge: 'DIR' }
  const pNorm = String(rawPath ?? '').trim()
  const ext = (pNorm.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] || '').toUpperCase()
  if (/^(MP4|MOV|WEBM|MKV|AVI|M4V)$/.test(ext)) return { kind: 'video', badge: ext }
  if (/^(PNG|JPE?G|WEBP|GIF|SVG|BMP|AVIF)$/.test(ext)) return { kind: 'image', badge: ext === 'JPEG' ? 'JPG' : ext }
  if (/^(WAV|MP3|FLAC|M4A|AAC|OGG)$/.test(ext)) return { kind: 'audio', badge: ext }
  if (ext === 'AEP') return { kind: 'project', badge: 'AE' }
  if (ext === 'PRPROJ') return { kind: 'project', badge: 'PR' }
  if (ext === 'BLEND') return { kind: 'project', badge: '3D' }
  if (/^(PSD|AI|FIG)$/.test(ext)) return { kind: 'project', badge: ext }
  if (/^(PY|MJS|CJS|JS|TS|TSX|JSX|HTML|CSS|SH|PS1)$/.test(ext)) return { kind: 'code', badge: ext }
  if (/^(MD|JSON|YAML|YML|TOML|TXT|PDF|CSV)$/.test(ext)) return { kind: 'doc', badge: ext }
  return { kind: 'file', badge: ext ? ext.slice(0, 4) : 'FILE' }
}

export function noteOutputsInState(state, paths, since, desc, how, now = Date.now(), fsStat = defaultStat) {
  const found = []
  for (const raw0 of mergePaths((paths ?? []).map(x => String(x ?? '').trim()).filter(Boolean), []).slice(0, 12)) {
    const raw = normalizeOsPath(raw0)
    if (SCRATCH_RE.test(raw)) continue
    if (isDismissedFileAt(state, raw, now)) continue
    const st = fsStat(raw)
    if (!st || st.kind !== 'file' || (since && st.mtimeMs < since - 2000)) continue
    found.push({ path: raw, kind: outputKind(raw), desc: short(desc, 120), at: now, how })
  }
  if (!found.length) return
  const next = [...(state.outputs ?? [])]
  for (const f of found) {
    const i = next.findIndex(x => pathKey(x.path) === pathKey(f.path))
    if (i < 0) next.push(f)
    else next[i] = { ...next[i], how: next[i].how === 'made' ? 'made' : f.how, at: f.at }
  }
  state.outputs = next.slice(-60)
}

export function dedupeKeyFiles(items, limit = 5) {
  const seen = new Set()
  const out = []
  for (const item of items ?? []) {
    if (!item || !item.path) continue
    const k = pathKey(item.path)
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(item)
    if (out.length >= limit) break
  }
  return out
}

export function pinFileInState(state, path, label, now = Date.now(), fsStat = defaultStat) {
  const norm = normalizeOsPath(path)
  if (isDismissedFileAt(state, norm, now)) return true
  const st = fsStat(norm)
  if (!st) return false
  const isDir = st.kind !== 'file'
  const name = String(norm ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? norm
  const item = { path: norm, label: short(label || name, 60), isDir, at: now }
  state.keyFiles = dedupeKeyFiles([item, ...(state.keyFiles ?? [])], 5)
  return true
}

export function handleSessionAppend(state, e, now = Date.now()) {
  const msg = e?.message ?? {}
  const nm = msg.name
  if (msg.type === 'attachment' && (nm === 'ultra_effort_enter' || nm === 'ultra_effort_exit')) {
    state.ultra = nm === 'ultra_effort_enter'
  }
  try {
    const c = msg.content
    const raw = typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => str(b?.text)).join('\n') : ''
    if (raw.includes('<task-notification>') || raw.includes('<SYSTEM_MESSAGE>')) clearEndedInState(state, raw, now)
  } catch {
    // ignore
  }
  if (e?.door === 'response' && msg.type === 'assistant' && e?.agentId === undefined) {
    const content = Array.isArray(msg.content) ? msg.content : []
    const text = plainLine(
      content
        .filter(b => b?.type === 'text' && typeof b.text === 'string')
        .map(b => b.text)
        .join(' '),
    )
    if (text) {
      const step = state.plan.steps.find(x => x.status === 'in_progress')?.content ?? ''
      state.log = [
        ...(state.log ?? []),
        { id: `say:${e.uuid || now}`, at: now, action: 'note', detail: short(text, 400), state: 'ok', step, kind: 'note' },
      ].slice(-300)
    }
  }
}

export function handleTurnStart(state, e, now = Date.now(), agentList = []) {
  if (e?.agentId !== undefined) {
    const agentId = e.agentId
    const info = (agentList ?? []).find(x => x.id === agentId)
    const label = e.label || info?.name || info?.description || info?.type || ''
    const old = (state.agents ?? []).find(x => x.id === agentId)
    const row = old
      ? { ...old, status: 'running', lastAt: now }
      : {
          id: agentId,
          label: short(label || `Helper ${(state.agents ?? []).length + 1}`, 40),
          startedAt: now,
          endedAt: 0,
          status: 'running',
          lastAction: 'starting',
          lastDetail: '',
          lastAt: now,
          calls: 0,
          hiccups: 0,
        }
    state.agents = [...(state.agents ?? []).filter(x => x.id !== agentId), row].slice(-12)
    return
  }

  const text = String(e?.text ?? '')
  const isWakeNotice = text.includes('<task-notification>') || (text.includes('<SYSTEM_MESSAGE>') && !text.includes('<USER_REQUEST>'))
  if (isWakeNotice) {
    clearEndedInState(state, text, now)
  } else {
    const said = detectLang(text)
    if (said) {
      state.lang = said
      setLang(said)
    }
    const cleanReq = extractUserRequest(text).trim()
    if (/^\/(?:ultracode|boost)\b/i.test(cleanReq)) {
      state.ultra = true
    } else if (cleanReq) {
      state.ultra = false
    }
    // Auto-pin existing user-mentioned files
    for (const m of cleanReq.match(OUT_RE) ?? []) {
      if (!SCRATCH_RE.test(m)) pinFileInState(state, m, '', now)
    }
  }
  state.wakeAt = 0
  if (text) {
    const task = isWakeNotice ? '' : taskOf(text)
    state.plan = {
      ...state.plan,
      project: task || state.plan.project,
      steps: isWakeNotice ? state.plan.steps : [],
      note: isWakeNotice ? state.plan.note : '',
    }
    state.issue = null
    if (!isWakeNotice) {
      resetRequestState(state)
    }
    state.activity = {
      ...state.activity,
      turnId: e.turnId || String(now),
      calls: isWakeNotice ? (state.activity.calls ?? 0) : 0,
      stepKey: '',
      stepCalls: 0,
      stepStartedAt: 0,
      stepDurations: [],
      failStreak: 0,
      hiccups: 0,
    }
    placeLiveInState(state, e.turnId || String(now), 0, now, { state: 'final', outcome: 'paused' })
  }
  state.activity = {
    ...state.activity,
    isWorking: true,
    lastAction: 'thinking',
    lastAt: now,
    turnAt: text ? now : state.activity.turnAt || now,
  }
}

export function handleTurnComplete(state, e, now = Date.now()) {
  if (e?.agentId !== undefined) {
    const agentId = e.agentId
    const failed = e.reason === 'error' || e.reason === 'refusal'
    const was = (state.agents ?? []).find(x => x.id === agentId)
    if (was && !failed && was.status === 'running' && was.calls >= 3) {
      state.helperHistory = [...(state.helperHistory ?? []), { calls: was.calls, ms: now - was.startedAt }].slice(-20)
    }
    state.agents = (state.agents ?? []).map(x =>
      x.id === agentId ? { ...x, status: failed ? 'failed' : 'done', endedAt: now } : x,
    )
    return null
  }

  const before = { ...state.activity }
  state.activity = { ...state.activity, isWorking: false, lastAction: 'waiting for you', lastAt: now }
  if (e?.reason === 'error' || e?.reason === 'refusal') {
    state.issue = {
      at: now,
      tool: 'Claude',
      title: e.reason === 'error' ? 'the run ended on an API error' : 'the model refused',
      text: `The last run ended with reason "${e.reason}".`,
      big: true,
    }
  } else {
    state.issue = null
  }
  state.renders = (state.renders ?? []).map(r =>
    r.status === 'running' && r.id.startsWith('auto:') ? { ...r, status: 'done', endedAt: now } : r,
  )
  state.claudeRuns = (state.claudeRuns ?? []).map(r =>
    r.status === 'running' && r.source !== 'session' && r.source !== 'bridge'
      ? { ...r, status: e?.reason === 'error' ? 'failed' : 'done', endedAt: now, updatedAt: now }
      : r,
  )

  const pl = state.plan
  const bad = state.issue
  const m = measure(pl, before, now)
  const took = before.turnAt && now > before.turnAt ? now - before.turnAt : e?.durationMs || 0
  const aborted = e?.reason === 'aborted' || e?.isAborted === true
  const outcome = bad
    ? 'problem'
    : aborted && (m.total ? m.done < m.total : !str(e?.answer).trim())
      ? 'paused'
      : 'done'
  const stillRunning = backgroundNowFromState(state, now).any
  if (outcome === 'done' && pl.steps.length && !stillRunning) {
    state.plan = { ...pl, steps: pl.steps.map(st => ({ ...st, status: 'completed' })) }
  }
  const summary = firstSentence(str(e?.answer))
  const turnId = str(e?.turnId) || before.turnId || String(now)
  if (!(state.rows ?? []).some(r => r.state === 'live')) {
    state.rows = [
      ...(state.rows ?? []),
      {
        id: `run-${turnId}-end`,
        turnId,
        state: 'live',
        title: '',
        startedAt: before.turnAt || now,
        took: 0,
        outcome: 'done',
        done: 0,
        total: 0,
        hiccups: 0,
      },
    ].slice(-80)
  }
  state.rows = (state.rows ?? []).map(r =>
    r.state === 'live'
      ? {
          ...r,
          state: 'final',
          outcome,
          title: state.plan.project,
          took,
          done: outcome === 'done' && !stillRunning ? m.total : m.done,
          total: m.total,
          hiccups: before.hiccups ?? 0,
          summary,
          answer: str(e?.answer).slice(0, 20000),
          finishedAt: now,
        }
      : r,
  )

  if (pl.steps.length && took > 20000) {
    const msg =
      outcome === 'problem'
        ? `✖ Stopped on a problem at step ${m.step}/${m.total}`
        : outcome === 'done'
          ? `✔ Finished ${m.total}/${m.total} steps in ${ago(took)}`
          : `⏸ Paused at step ${m.step}/${m.total} after ${ago(took)}`
    return T(pl.project ? `${msg} · ${pl.project}` : msg, state.lang)
  }
  return null
}

export function handleProgressTool(state, args = {}, now = Date.now(), fsStat = defaultStat) {
  if (
    Array.isArray(args.steps) ||
    Array.isArray(args.items) ||
    Array.isArray(args.plan) ||
    args.advance ||
    Array.isArray(args.done) ||
    typeof args.done === 'number' ||
    typeof args.start === 'number' ||
    typeof args.doing === 'number'
  ) {
    const beforeSteps = state.plan.steps
    const doneBefore = beforeSteps.filter(s => s.status === 'completed').length
    const steps = applyPlanCall(beforeSteps, args)
    state.plan = { ...state.plan, steps, updatedAt: now }
    const doneAfter = steps.filter(s => s.status === 'completed').length
    if (doneAfter > doneBefore && !args.renders && !args.render) {
      state.renders = (state.renders ?? []).map(r =>
        r.status === 'running' && r.id.startsWith('job:')
          ? { ...r, status: 'done', endedAt: now, done: r.total || r.done }
          : r,
      )
    }
    const turnId = state.activity.turnId
    if (turnId && doneAfter > doneBefore && doneAfter < steps.length && !Array.isArray(args.items) && !Array.isArray(args.steps)) {
      const finished = steps[doneAfter - 1]?.content ?? ''
      placeLiveInState(state, turnId, doneAfter, now, { state: 'step', title: finished, done: doneAfter, total: steps.length })
    }
  }
  state.plan = {
    ...state.plan,
    project: str(args.project) || str(args.title) || state.plan.project,
    note: typeof args.note === 'string' ? args.note : state.plan.note,
    updatedAt: now,
  }
  if (typeof args.note === 'string' && args.note) {
    const step = state.plan.steps.find(s => s.status === 'in_progress')?.content ?? ''
    const prevLog = state.log ?? []
    const lastEntry = prevLog[prevLog.length - 1]
    if (!(lastEntry?.kind === 'note' && lastEntry.detail === args.note)) {
      state.log = [
        ...prevLog,
        { id: `note:${now}`, at: now, action: 'note', detail: args.note, state: 'ok', step, kind: 'note' },
      ].slice(-200)
    }
    state._lastSaidAt = now
  }
  if (typeof args.ultra === 'boolean') {
    state.ultra = args.ultra === true
  }
  const kf = str(args.file)
  if (kf) {
    pinFileInState(state, kf, str(args.fileLabel), now, fsStat)
  }
  if (args.pin) {
    const pins = Array.isArray(args.pin) ? args.pin : [args.pin]
    for (const item of pins) {
      const p = typeof item === 'string' ? item : str(item?.path)
      const lbl = typeof item === 'object' && item !== null ? str(item.label) : ''
      if (!p) continue
      const pinned = pinFileInState(state, p, lbl, now, fsStat)
      if (!pinned) {
        // Allow pinning planned folders/files even before creation
        const pNorm = normalizeOsPath(p)
        if (!isDismissedFileAt(state, pNorm, now)) {
          const isDir = !/\.[a-z0-9]{1,6}$/i.test(pNorm)
          const name = pNorm.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? pNorm
          const entry = { path: pNorm, label: short(lbl || name, 60), isDir, at: now }
          state.keyFiles = dedupeKeyFiles([entry, ...(state.keyFiles ?? [])], 5)
        }
      }
    }
  }
  if (typeof args.unpin === 'string' && args.unpin) {
    unpinFileInState(state, args.unpin.trim(), now)
  }
  const pic = str(args.picture)
  if (pic) {
    const st = fsStat(pic)
    if (st && st.kind === 'file') {
      state.pictures = mergePaths([pic], state.pictures).slice(0, 40)
    }
    const said = str(args.note) || state.plan.steps.find(x => x.status === 'in_progress')?.content || 'Picture'
    noteOutputsInState(state, [pic], 0, said, 'made', now, fsStat)
  }
  const renderList = Array.isArray(args.renders) ? args.renders : args.render ? [args.render] : []
  for (const r of renderList) {
    if (!r || typeof r.label !== 'string') continue
    const label = r.label
    const said = str(args.note) || state.plan.steps.find(x => x.status === 'in_progress')?.content || 'Render'
    if (r.status === 'done') {
      noteOutputsInState(state, label.match(OUT_RE) ?? [], 0, said, 'made', now, fsStat)
    }
    const status = r.status === 'done' || r.status === 'failed' ? r.status : 'running'
    const id = r.id ? `job:${r.id}` : `job:${label.toLowerCase().replace(/\s+/g, '-')}`
    const old = (state.renders ?? []).find(x => x.id === id)
    const row = {
      id,
      label,
      startedAt: old?.startedAt ?? now,
      endedAt: status === 'running' ? 0 : now,
      status,
      done: typeof r.done === 'number' ? r.done : (old?.done ?? 0),
      total: typeof r.total === 'number' ? r.total : (old?.total ?? 0),
      ...(typeof r.log === 'string' && r.log ? { logPath: r.log } : old?.logPath ? { logPath: old.logPath } : {}),
    }
    state.renders = [row, ...(state.renders ?? []).filter(x => x.id !== row.id)].slice(0, 20)
  }
  const curStep = state.plan.steps.find(s => s.status === 'in_progress')?.content ?? ''
  if (curStep && state.activity.stepKey !== curStep) {
    state.activity = {
      ...state.activity,
      stepKey: curStep,
      stepCalls: 0,
      stepStartedAt: now,
    }
  }
  state.activity = { ...state.activity, lastAt: now }
  return { result: 'Progress updated.', text: 'Progress updated.' }
}

export function handlePreToolUse(state, e, now = Date.now()) {
  const rawTool = e.tool || e.toolCall?.name || ''
  const rawArgs = e.toolCall?.args ?? e.input ?? e
  const { tool, args } = unwrapToolCall(rawTool, rawArgs)
  const id = e.tool_use_id || (e.stepIdx !== undefined ? `step-${e.stepIdx}-${now}` : `${now}-${Math.random().toString(36).slice(2, 6)}`)
  const agentId = e.agentId

  if (AGY_OWN_TOOLS.has(tool)) {
    return { id, tool, args, isOwn: true }
  }

  if (tool === 'ask_question') {
    state.activity = {
      ...state.activity,
      isWorking: true,
      lastAction: 'waiting for your answer',
      lastAt: now,
    }
    return { id, tool, args, isAskQuestion: true }
  }

  if (tool === 'Skill') {
    const sk = str(args.skill).toLowerCase()
    if (sk === 'ultracode' || sk === 'boost') {
      state.ultra = true
    } else if (sk === 'teamwork' || sk === 'swarm') {
      const skArgs = str(args.args)
      const label = `/${sk}${skArgs ? `: ${skArgs}` : ''}`
      state.bgJobs = [
        ...(state.bgJobs ?? []).filter(j => j.id !== `wf-${sk}`),
        { id: `wf-${sk}`, label, kind: 'workflow', startedAt: now },
      ].slice(-12)
    }
  }

  if (tool === 'Agent' && agentId !== undefined) {
    const lbl = str(args.description) || str(args.Role) || agentId
    handleTurnStart(state, { agentId, label: lbl }, now)
    return { id, tool, args, agentId, isAgentLaunch: true }
  }

  if (agentId !== undefined) {
    const action = friendlyToolAction(tool, args)
    const detail = detailOf(tool, args)
    const todo = args.todos ?? args.items
    const planNums =
      Array.isArray(todo) && todo.length
        ? { planDone: todo.filter(t => t.status === 'completed').length, planTotal: todo.length }
        : {}
    if (!(state.agents ?? []).some(x => x.id === agentId)) {
      handleTurnStart(state, { agentId, label: agentId }, now)
    }
    state.agents = (state.agents ?? []).map(x =>
      x.id === agentId ? { ...x, ...planNums, lastAction: action, lastDetail: detail, lastAt: now, calls: x.calls + 1 } : x,
    )
    state.log = [
      ...(state.log ?? []),
      { id, at: now, action, detail, state: 'running', step: '', kind: kindOf(tool, args), agent: agentId },
    ].slice(-300)
    state.activity = { ...state.activity, lastAt: now }
    return { id, tool, args, agentId }
  }

  const singleAct = friendlyToolAction(tool, args)
  const singleDet = detailOf(tool, args)
  const richLiveAct = singleDet ? `${singleAct}: ${short(singleDet, 48)}` : singleAct

  state.activity = {
    ...state.activity,
    isWorking: true,
    lastAction: richLiveAct,
    lastToolAction: singleAct,
    lastToolDetail: singleDet,
    lastAt: now,
    calls: (state.activity.calls ?? 0) + 1,
  }

  if (tool === 'mcp__ccd_turn__wrap_up') {
    state.plan = {
      ...state.plan,
      steps: state.plan.steps.map(st => ({ ...st, status: 'completed' })),
      updatedAt: now,
    }
  }
  if (AGY_PLAN_TOOLS.has(tool)) {
    const before = state.plan
    const doneBefore = before.steps.filter(s => s.status === 'completed').length
    const steps = applyPlanCall(before.steps, args)
    state.plan = { ...state.plan, steps, updatedAt: now }
    const doneAfter = steps.filter(s => s.status === 'completed').length
    if (doneAfter > doneBefore && !args.renders && !args.render) {
      state.renders = (state.renders ?? []).map(r =>
        r.status === 'running' && r.id.startsWith('job:')
          ? { ...r, status: 'done', endedAt: now, done: r.total || r.done }
          : r,
      )
    }
    const turnId = state.activity.turnId
    if (turnId && doneAfter > doneBefore && doneAfter < steps.length && !Array.isArray(args.items) && !Array.isArray(args.steps)) {
      const finished = steps[doneAfter - 1]?.content ?? ''
      placeLiveInState(state, turnId, doneAfter, now, { state: 'step', title: finished, done: doneAfter, total: steps.length })
    }
  }

  const stepAtStart = state.plan.steps.find(s => s.status === 'in_progress')?.content ?? ''
  state.log = [
    ...(state.log ?? []),
    { id, at: now, action: singleAct, detail: singleDet, state: 'running', step: stepAtStart, kind: kindOf(tool, args) },
  ].slice(-200)

  const cmd = str(args.command) || str(args.CommandLine)
  const isRender = (tool === 'Bash' || tool === 'PowerShell' || tool === 'run_command') && isRenderCommand(cmd)
  if (isRender) {
    const label = short(str(args.description) || str(args.toolSummary) || cmd, 60)
    state.renders = [
      { id: `auto:${id}`, label, startedAt: now, endedAt: 0, status: 'running', done: 0, total: 0 },
      ...(state.renders ?? []),
    ].slice(0, 20)
  }

  const isClaude =
    CLAUDE_TOOL_RE.test(tool) ||
    ((tool === 'Bash' || tool === 'PowerShell' || tool === 'run_command') && CLAUDE_CLI_RE.test(cmd))
  if (isClaude) {
    const meta = parseClaudeCallMeta(tool, args)
    state.claudeRuns = [
      ...(state.claudeRuns ?? []).filter(r => r.id !== id),
      {
        id,
        tool,
        model: meta.model,
        mode: meta.mode,
        label: meta.label,
        action: meta.label || 'Asking Claude',
        detail: '',
        startedAt: now,
        updatedAt: now,
        endedAt: 0,
        status: 'running',
        calls: 1,
      },
    ].slice(-8)
  }

  if (state.activity.stepKey === stepAtStart) {
    state.activity = { ...state.activity, stepCalls: (state.activity.stepCalls ?? 0) + 1 }
  } else {
    state.activity = {
      ...state.activity,
      stepKey: stepAtStart,
      stepCalls: 0,
      stepStartedAt: now,
      stepDurations:
        state.activity.stepKey && state.activity.stepStartedAt
          ? [...(state.activity.stepDurations ?? []), now - state.activity.stepStartedAt].slice(-20)
          : (state.activity.stepDurations ?? []),
    }
  }

  return { id, tool, args, isRender, isClaude, stepAtStart }
}

export function handlePostToolUse(state, preInfo, ran = {}, end = Date.now(), fsStat = defaultStat, fsRead = defaultRead) {
  const { id, tool, args = {}, agentId, isRender, isClaude, stepAtStart = '', isOwn, isAgentLaunch, isAskQuestion } = preInfo
  if (isOwn) {
    state.activity = { ...state.activity, lastAt: end }
    return handleProgressTool(state, args, end, fsStat)
  }
  if (isAskQuestion) {
    state.activity = { ...state.activity, lastAction: 'thinking', lastAt: end }
    return
  }

  const failed = Boolean(ran?.isError === true || (typeof ran?.error === 'string' && ran.error.length > 0))
  const errorText = str(ran?.errorMessage) || str(ran?.text) || str(ran?.error) || 'No error text.'

  if (isAgentLaunch && agentId !== undefined) {
    handleTurnComplete(state, { agentId, reason: failed ? 'error' : 'answer' }, end)
    return
  }

  if (agentId !== undefined) {
    state.log = (state.log ?? []).map(x => (x.id === id ? { ...x, state: failed ? 'error' : 'ok' } : x))
    if (failed) {
      state.agents = (state.agents ?? []).map(x => (x.id === agentId ? { ...x, hiccups: x.hiccups + 1 } : x))
    }
    state.activity = { ...state.activity, lastAt: end }
    return
  }

  if (!failed) {
    const res = ran?.result ?? {}
    const text = str(ran?.text) || str(ran?.output)
    if (tool === 'Agent' && (args.run_in_background === true || /agentId:\s*[\w-]+/i.test(text))) {
      const asyncId = text.match(/agentId:\s*([\w-]+)/i)?.[1] || `agent-${end}`
      const lbl = str(args.description) || str(args.subagent_type) || 'Helper'
      handleTurnStart(state, { agentId: asyncId, label: lbl }, end)
    }
    const isBgCmd =
      BG_CAPABLE_TOOLS.has(tool) &&
      (args.run_in_background === true ||
        args.IsDaemon === true ||
        tool === 'Monitor' ||
        tool === 'Workflow' ||
        tool === 'run_workflow' ||
        Boolean(res?.backgroundTaskId) ||
        /^(?:Created At:[^\n]*\n)?Tool is running as a background task with task id:/im.test(text) ||
        /^Command running in background with ID:/im.test(text))
    const bgId =
      str(res?.backgroundTaskId) ||
      str(res?.taskId) ||
      str(res?.task_id) ||
      (isBgCmd
        ? (text.match(/task[ _-]?id:?\s*`?([\w/-]{1,})/i)?.[1]?.split('/').pop() ??
            text.match(/\bID:?\s*`?([\w-]{1,})/)?.[1] ??
            '')
        : '')

    if (bgId && isBgCmd) {
      let script = str(args.script) || str(args.Script)
      const scriptPath = str(args.scriptPath) || str(args.ScriptPath)
      if (!script && (tool === 'Workflow' || tool === 'run_workflow') && scriptPath) {
        script = (fsRead(scriptPath) || '').slice(0, 4000)
      }
      const isWf = tool === 'Workflow' || tool === 'run_workflow'
      const wfName = isWf
        ? script.match(/description:\s*['"`]([^'"`]+)/)?.[1] ||
          script.match(/name:\s*['"`]([^'"`]+)/)?.[1] ||
          str(args.Description) ||
          str(args.name) ||
          'multi-agent workflow'
        : ''
      const cmdStr = str(args.command) || str(args.CommandLine)
      const label = short(wfName || str(args.description) || str(args.toolSummary) || cmdStr || friendly(tool), 70)
      const rawOutMatch =
        text.match(/Task logs are available at:\s*file:\/\/\/?([^\s\r\n]+)/i)?.[1] ??
        text.match(/(?:written to|Output(?: file)?):?\s*([A-Za-z]:[\\/][^\n]+?\.(?:output|log|txt)|\/[^\s]+?\.(?:output|log|txt))/i)?.[1] ??
        ''
      const outputPath = rawOutMatch ? decodeURIComponent(rawOutMatch) : ''
      const phaseBlock = script.match(/phases:\s*\[([\s\S]*?)\]/)?.[1] ?? ''
      const phases = [
        ...[...phaseBlock.matchAll(/title:\s*['"`]([^'"`]+)/g)].map(x => x[1]),
        ...[...script.matchAll(/\bphase\(\s*['"`]([^'"`]+)/g)].map(x => x[1]),
      ]
      state.bgJobs = [
        ...(state.bgJobs ?? []).filter(j => j.id !== bgId),
        {
          id: bgId,
          label,
          kind: tool === 'Monitor' ? 'watcher' : isWf ? 'workflow' : 'job',
          startedAt: end,
          ...jobTiming(`${label}\n${cmdStr}`, end),
          ...(outputPath ? { outputPath } : {}),
          ...(targetOf(cmdStr) ? { target: targetOf(cmdStr) } : {}),
          ...(phases.length ? { phases } : {}),
        },
      ].slice(-12)
      pollLiveState(state, end, fsStat, fsRead)
    }

    if (tool === 'ScheduleWakeup' || tool === 'schedule') {
      const secs =
        typeof args.delaySeconds === 'number'
          ? args.delaySeconds
          : typeof args.DurationSeconds === 'number'
            ? args.DurationSeconds
            : Number(args.DurationSeconds) || 0
      state.wakeAt = args.stop === true || !secs ? 0 : end + secs * 1000
    }

    if (tool === 'TaskStop' || (tool === 'manage_task' && str(args.Action) === 'kill')) {
      const gone = (str(args.task_id) || str(args.shell_id) || str(args.TaskId)).split('/').pop()
      if (gone) state.bgJobs = (state.bgJobs ?? []).filter(j => j.id !== gone)
    }

    if (tool === 'invoke_subagent') {
      const convId =
        str(res?.conversationId) ||
        text.match(/conversationId["':\s]+([0-9a-f-]{8,})/i)?.[1] ||
        `sub-${end}`
      const role = str(args.Role) || str(args.TypeName) || 'Helper'
      handleTurnStart(state, { agentId: convId, label: role }, end)
    }
  }

  state.log = (state.log ?? []).map(x => (x.id === id ? { ...x, state: failed ? 'error' : 'ok' } : x))

  if (isRender && args.run_in_background !== true && args.IsDaemon !== true) {
    state.renders = (state.renders ?? []).map(r =>
      r.id === `auto:${id}` ? { ...r, status: failed ? 'failed' : 'done', endedAt: end } : r,
    )
  }

  if (isClaude && args.run_in_background !== true && args.IsDaemon !== true) {
    const endedRow = (state.claudeRuns ?? []).find(r => r.id === id)
    if (endedRow && !failed && endedRow.status === 'running' && end - (endedRow.startedAt || end) >= 3000) {
      state.claudeHistory = [
        ...(state.claudeHistory ?? []),
        { key: jobKey(`${endedRow.model}:${endedRow.label}`), model: endedRow.model, ms: end - endedRow.startedAt },
      ].slice(-40)
    }
    state.claudeRuns = (state.claudeRuns ?? []).map(r =>
      r.id === id
        ? {
            ...r,
            status: failed ? 'failed' : 'done',
            endedAt: end,
            updatedAt: end,
            action: failed ? short(errorText, 72) : 'Done',
          }
        : r,
    )
  }

  if (!failed) {
    const fileArg = str(args.file_path) || str(args.notebook_path) || str(args.Path) || str(args.TargetFile)
    const cmdArg = str(args.command) || str(args.CommandLine)
    const text = [fileArg, cmdArg].join('\n')
    const candidates = [...new Set(text.match(IMAGE_RE) ?? [])].slice(0, 10)
    const real = []
    for (const c of candidates) {
      const st = fsStat(c)
      if (st && st.kind === 'file') real.push(c)
    }
    if (real.length) state.pictures = mergePaths(real, state.pictures).slice(0, 40)

    const why = str(args.description) || str(args.toolSummary) || stepAtStart || friendly(tool)
    if (
      tool === 'Write' ||
      tool === 'Edit' ||
      tool === 'NotebookEdit' ||
      tool === 'write_file' ||
      tool === 'edit_file' ||
      tool === 'write_to_file'
    ) {
      const how = tool === 'Write' || tool === 'write_file' || tool === 'write_to_file' ? 'made' : 'edited'
      noteOutputsInState(state, [fileArg], 0, why, how, end, fsStat)
    } else if (tool === 'Bash' || tool === 'PowerShell' || tool === 'run_command') {
      const since = state.activity.turnAt || end - 600000
      noteOutputsInState(state, cmdArg.match(OUT_RE) ?? [], since, why, 'made', end, fsStat)
    }
  }

  const isBenignReadMiss =
    failed &&
    (tool === 'read_file' || tool === 'view_file') &&
    /does not exist|no such file|enoent/i.test(errorText)

  if (failed && !INTERNAL.has(tool) && !isBenignReadMiss) {
    state.activity = {
      ...state.activity,
      failStreak: (state.activity.failStreak ?? 0) + 1,
      hiccups: (state.activity.hiccups ?? 0) + 1,
    }
    state.issue = { at: end, tool, title: `${friendly(tool)} failed`, text: short(errorText, 600) }
  } else if (!failed) {
    state.activity = { ...state.activity, failStreak: 0 }
    if (state.issue && !state.issue.big && state.issue.tool === tool) {
      state.issue = null
    }
  }

  const postSummaryAct = state.activity.batchAfterLabel
    ? state.activity.batchAfterLabel
    : state.activity.lastToolDetail
      ? `Analyzing ${short(state.activity.lastToolDetail, 48)}`
      : 'Analyzing results'

  state.activity = {
    ...state.activity,
    lastAt: end,
    lastAction: state.activity.isWorking ? postSummaryAct : state.activity.lastAction,
  }
}

function isPidAliveSafe(pid) {
  const n = Number(pid)
  if (!Number.isFinite(n) || n <= 0) return true
  try {
    process.kill(n, 0)
    return true
  } catch (e) {
    return e?.code === 'EPERM'
  }
}

export function writeJsonAtomic(filePath, data) {
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true })
  const payload = JSON.stringify(data, null, 2)
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(tmp, payload, 'utf-8')
    renameSync(tmp, filePath)
  } catch {
    try {
      writeFileSync(filePath, payload, 'utf-8')
    } catch {
      // ignore atomic write fallback failure
    }
  }
}

function readLiveRunsSource(filePath, mtimeKey, state, fsStat, fsRead) {
  const st = fsStat(filePath)
  if (!st || st.kind !== 'file' || st.size > 1000000) return { changed: false, runs: null }
  if (st.mtimeMs <= (state[mtimeKey] ?? 0)) return { changed: false, runs: null }
  const raw = fsRead(filePath)
  if (!raw) return { changed: false, runs: null }
  try {
    const data = JSON.parse(raw)
    state[mtimeKey] = st.mtimeMs
    return { changed: true, runs: Array.isArray(data?.runs) ? data.runs : [] }
  } catch {
    return { changed: false, runs: null }
  }
}

export function pollClaudeLiveFile(state, now = Date.now(), fsStat = defaultStat, fsRead = defaultRead, opts = {}) {
  const bridgePath = opts.bridgePath || process.env.AGY_CLAUDE_LIVE_PATH || join(homedir(), '.claude', 'claude-bridge-live.json')
  const sessionPath =
    opts.sessionPath || process.env.AGY_CLAUDE_SESSION_LIVE_PATH || join(homedir(), '.claude', 'claude-session-live.json')

  const sources = [
    { source: 'bridge', ...readLiveRunsSource(bridgePath, '_claudeLiveMtime', state, fsStat, fsRead) },
    { source: 'session', ...readLiveRunsSource(sessionPath, '_claudeSessionMtime', state, fsStat, fsRead) },
  ]
  if (!sources.some(s => s.changed)) return

  const next = [...(state.claudeRuns ?? [])]
  for (const src of sources) {
    if (!src.changed || !src.runs) continue
    const matchedIds = new Set()
    for (const r of src.runs) {
      if (!r || !r.id) continue
      matchedIds.add(r.id)
      const isFreshRunning = r.status === 'running' && now - (r.updatedAt || r.startedAt || now) < 90000
      const mappedStatus =
        r.status === 'running' ? (isFreshRunning ? 'running' : 'done') : r.status === 'error' || r.status === 'failed' ? 'failed' : 'done'
      const idx = next.findIndex(
        x =>
          x.id === r.id ||
          ((x.source || 'bridge') === src.source &&
            x.status === 'running' &&
            r.status === 'running' &&
            !r.pid &&
            Math.abs((x.startedAt || 0) - (r.startedAt || 0)) < 15000),
      )
      const row = {
        id: r.id,
        source: r.source || src.source,
        tool: r.tool || (src.source === 'session' ? 'claude-code' : 'ask_claude'),
        model: r.model || 'Claude',
        mode: r.mode || '',
        label: short(oneLine(r.label || 'Claude Code'), 54),
        action: oneLine(r.action || (mappedStatus === 'running' ? 'Working in Claude Code' : 'Done')),
        detail: '',
        startedAt: r.startedAt || now,
        updatedAt: r.updatedAt || now,
        endedAt: r.endedAt || (mappedStatus !== 'running' ? r.updatedAt || now : 0),
        status: mappedStatus,
        pct: typeof r.pct === 'number' && Number.isFinite(r.pct) ? Math.max(0, Math.min(100, Math.round(r.pct))) : null,
        doneSteps: typeof r.doneSteps === 'number' ? r.doneSteps : null,
        totalSteps: typeof r.totalSteps === 'number' ? r.totalSteps : null,
        stepsText: typeof r.stepsText === 'string' ? r.stepsText : '',
        skills: Array.isArray(r.skills) ? r.skills.map(x => String(x)).filter(Boolean).slice(0, 4) : [],
        workersWorking: typeof r.workersWorking === 'number' ? r.workersWorking : 0,
        workersTotal: typeof r.workersTotal === 'number' ? r.workersTotal : 0,
        pid: r.pid || 0,
        cwd: r.cwd || '',
        bytes: r.bytes || 0,
      }
      if (idx >= 0) {
        const prev = next[idx]
        if (
          prev.status === 'running' &&
          mappedStatus === 'done' &&
          (row.endedAt || now) - (row.startedAt || now) >= 3000
        ) {
          state.claudeHistory = [
            ...(state.claudeHistory ?? []),
            { key: jobKey(`${row.model}:${row.label}`), model: row.model, ms: (row.endedAt || now) - (row.startedAt || now) },
          ].slice(-40)
        }
        next[idx] = { ...prev, ...row, id: prev.id || row.id }
        matchedIds.add(next[idx].id)
      } else if (mappedStatus === 'running' || now - (r.endedAt || r.updatedAt || 0) < CLAUDE_VICTORY_MS) {
        next.push(row)
        matchedIds.add(row.id)
      }
    }
    // If a live snapshot file dropped a previously running entry from the same source, mark it completed.
    for (const item of next) {
      if ((item.source || 'bridge') === src.source && item.status === 'running' && !matchedIds.has(item.id)) {
        item.status = 'done'
        item.endedAt = item.endedAt || now
        item.pct = 100
      }
    }
  }
  state.claudeRuns = next
    .filter(r => r.status === 'running' || !r.endedAt || now - r.endedAt < 120000)
    .slice(-10)
}

export function pollAgyDelegationFile(state, now = Date.now(), fsStat = defaultStat, fsRead = defaultRead, customPath = '') {
  const livePath = customPath || process.env.AGY_GEMINI_LIVE_PATH || join(homedir(), '.claude', 'antigravity-live.json')
  const parsed = readLiveRunsSource(livePath, '_agyLiveMtime', state, fsStat, fsRead)
  if (!parsed.changed || !parsed.runs) return
  const next = []
  for (const r of parsed.runs) {
    if (!r || !r.id) continue
    const isFreshRunning = r.status === 'running' && now - (r.updatedAt || r.startedAt || now) < 90000
    const status = r.status === 'running' ? (isFreshRunning ? 'running' : 'done') : r.status === 'error' || r.status === 'failed' ? 'failed' : 'done'
    if (status !== 'running' && r.endedAt && now - r.endedAt > CLAUDE_VICTORY_MS) continue
    next.push({
      id: r.id,
      tool: r.tool || 'ask_gemini',
      model: r.model || 'gemini-4-carbon-medium',
      mode: r.mode || 'read-only',
      label: short(oneLine(r.label || 'Gemini 4 Carbon'), 52),
      action: oneLine(r.action || (status === 'running' ? 'Working in Antigravity' : 'Done')),
      startedAt: r.startedAt || now,
      updatedAt: r.updatedAt || now,
      endedAt: r.endedAt || (status !== 'running' ? r.updatedAt || now : 0),
      status,
      steps: typeof r.steps === 'number' ? r.steps : 0,
      convId: r.convId || '',
      monitorPath: r.monitorPath || '',
      pid: r.pid || 0,
    })
  }
  state.agyDelegations = next.slice(-8)
}

export function publishAntigravityIdeLive(state, { appDataDir = '', conversationId = '', now = Date.now(), livePath = '' } = {}) {
  if (!conversationId || conversationId === 'default') return
  const outPath = livePath || process.env.AGY_IDE_LIVE_PATH || join(homedir(), '.claude', 'antigravity-ide-live.json')
  if (outPath === 'off') return
  try {
    const a = state?.activity ?? {}
    const p = state?.plan ?? { project: '', steps: [] }
    const m = measure(p, a, now)
    const bg = backgroundNowFromState(state, now)
    const last = (state?.rows ?? []).slice().reverse().find(r => r.state === 'final')
    const isWorking = Boolean(a.isWorking)
    const isActive = isWorking || bg.any
    const isVictoryRecent = Boolean(!isActive && last?.finishedAt && now - last.finishedAt < VICTORY_MS)

    let existingRuns = []
    if (existsSync(outPath)) {
      try {
        const parsed = JSON.parse(readFileSync(outPath, 'utf-8'))
        if (Array.isArray(parsed?.runs)) existingRuns = parsed.runs
      } catch {
        existingRuns = []
      }
    }

    const pruned = existingRuns.filter(r => {
      if (!r || !r.id || r.convId === conversationId) return false
      if (r.pid && !isPidAliveSafe(r.pid)) return false
      if (r.status === 'running') return now - (r.updatedAt || r.startedAt || 0) < 90000
      return now - (r.endedAt || r.updatedAt || 0) < 120000
    })

    if (isActive || isVictoryRecent) {
      const curStep = (p.steps ?? []).find(s => s.status === 'in_progress')
      const title = short(oneLine(p.project || titleNowFromState(state) || 'Antigravity'), 54)
      const isProblem = !isActive && last?.outcome === 'problem'
      const agentsAll = state?.agents ?? []
      const subWorking = agentsAll.filter(x => x.status === 'running').length
      const subTotal = agentsAll.length
      const topHelper = bg.helpers[0]
      const action = isWorking
        ? oneLine(curStep?.content || a.lastAction || 'Working in Antigravity')
        : bg.any
          ? oneLine(
              topHelper
                ? `${topHelper.label}${topHelper.lastAction ? `: ${topHelper.lastAction}` : ''}`
                : bg.renders[0]?.label || bg.jobs[0]?.label || 'Working in background',
            )
          : isProblem
            ? 'Stopped on a problem'
            : oneLine(last?.summary || 'Finished')
      pruned.push({
        id: `agy-ide-${conversationId}`,
        convId: conversationId,
        source: 'antigravity-ide',
        model: state?.telemetry?.model || 'Antigravity IDE',
        mode: state?.ultra ? 'boost' : bg.any && !isWorking ? 'background' : '',
        label: title,
        action: short(action, 92),
        status: isProblem ? 'error' : isActive ? 'running' : 'done',
        pct: isActive ? m.pct : isProblem ? m.pct : 100,
        doneSteps: m.done,
        totalSteps: m.total,
        stepsText: m.total ? `${m.done}/${m.total}` : '',
        subagentsWorking: subWorking,
        subagentsTotal: subTotal,
        skills: (state?.skills ?? []).slice(0, 4).map(s => s.label),
        contextTokens: state?.telemetry?.contextTokens || 0,
        startedAt: a.turnAt || last?.startedAt || now,
        updatedAt: now,
        endedAt: isActive ? 0 : last?.finishedAt || now,
        appDataDir: appDataDir || '',
        pid: process.pid,
      })
    }

    writeJsonAtomic(outPath, { updatedAt: now, runs: pruned.slice(-8) })
  } catch {
    // never crash tracker loop on live status export
  }
}

export function pollLiveState(state, now = Date.now(), fsStat = defaultStat, fsRead = defaultRead) {
  const finishedJobIds = new Set()
  for (const j of state.bgJobs ?? []) {
    if (j.target) {
      const ts = fsStat(j.target)
      if (ts && ts.kind === 'file' && ts.mtimeMs >= j.startedAt - 2000 && ts.size !== j.targetSize) {
        j.targetSize = ts.size
        j.targetGrewAt = now
      }
    }
    if (!j.outputPath) continue
    const st = fsStat(j.outputPath)
    if (!st || st.kind !== 'file' || st.size > 8000000) continue
    if (st.mtimeMs <= (j.lastOutputAt ?? 0) && st.size === (j.lastOutputSize ?? -1)) continue
    const content = fsRead(j.outputPath)
    if (content === null) continue
    const got = parseProgress(content)
    if (got.done !== undefined) j.done = got.done
    if (got.total !== undefined) j.total = got.total
    if (got.line) j.lastLine = got.line
    j.lastOutputAt = st.mtimeMs
    j.lastOutputSize = st.size

    const nonEmptyLines = content
      .split(/[\r\n]+/)
      .map(x => x.trim())
      .filter(Boolean)
    const finalLine = nonEmptyLines[nonEmptyLines.length - 1] ?? ''
    const isFinishedLog =
      /\[\s*exited with code\s+-?\d+\s*\]/i.test(content) ||
      /(?:^|\n)\s*(?:[✓✔]\s*Built\b|Render complete!?|Finished rendering|ALL [A-Z0-9 _&-]+ PASSED!|FAILED at [^\r\n]+\(exit \d+\))/i.test(content) ||
      /muxing overhead:\s*\d+(?:\.\d+)?%/i.test(finalLine)
    if (isFinishedLog) {
      finishedJobIds.add(j.id)
      if (!isServer(j) && j.kind === 'job' && !j.endsAt && now - j.startedAt >= 5000) {
        state.jobHistory = [
          ...(state.jobHistory ?? []),
          { key: jobKey(j.label), ms: now - j.startedAt },
        ].slice(-60)
      }
    }
  }
  const jobsSnapshot = [...(state.bgJobs ?? [])]
  if (finishedJobIds.size > 0) {
    state.bgJobs = (state.bgJobs ?? []).filter(j => !finishedJobIds.has(j.id))
  }
  for (const r of state.renders ?? []) {
    if (r.status !== 'running') continue
    const linked = jobsSnapshot.find(j => isSameBgRender(r, j))
    if (linked) {
      r.linkedBgId = linked.id
      if (typeof linked.done === 'number' && linked.done > (r.done ?? 0)) r.done = linked.done
      if (typeof linked.total === 'number' && linked.total > 0 && (!r.total || r.total === linked.total)) r.total = linked.total
      if (finishedJobIds.has(linked.id)) {
        r.status = 'done'
        r.endedAt = now
        r.done = r.total || r.done
        continue
      }
    }
    const logToRead = r.logPath || linked?.outputPath
    if (!logToRead) continue
    const st = fsStat(logToRead)
    if (!st || st.kind !== 'file' || st.size > 8000000) continue
    const content = fsRead(logToRead)
    if (content === null) continue
    const got = parseProgress(content)
    if (got.done === undefined) continue
    r.done = Math.max(r.done ?? 0, got.done ?? 0)
    r.total = got.total ?? r.total
  }
  if (Array.isArray(state._directPlan?.renders) && Array.isArray(state.renders)) {
    state._directPlan.renders = state._directPlan.renders.map(dr => {
      const live = state.renders.find(r => r.id === dr.id)
      return live ? { ...dr, status: live.status, endedAt: live.endedAt, done: live.done, total: live.total, linkedBgId: live.linkedBgId } : dr
    })
  }
  pollClaudeLiveFile(state, now, fsStat, fsRead)
  pollAgyDelegationFile(state, now, fsStat, fsRead)
}

// ---------------------------------------------------------------------------
// View Model Builder (shared by Sidecar UI, Inline HTML Card, and Tests)
// ---------------------------------------------------------------------------

export function buildViewModel(state, now = Date.now(), opts = {}) {
  setLang(state.lang === 'fr' || state.lang === 'ja' ? state.lang : 'en')
  const isWorking = opts.isWorking !== undefined ? Boolean(opts.isWorking) : Boolean(state.activity.isWorking)
  const hasSurvey = Boolean(opts.hasSurvey)
  const isCompact = Boolean(opts.compact || process.env.CLAUDE_PROGRESS_COMPACT === '1' || process.env.AGY_PROGRESS_COMPACT === '1')
  const p = state.plan
  const a = state.activity
  const bad = state.issue
  const m = measure(p, a, now)
  const { isBig, stalled } = bigProblem(a, bad, now)
  const bg = backgroundNowFromState(state, now)
  const last = [...(state.rows ?? [])].reverse().find(r => r.state === 'final')
  const isUltra = Boolean(state.ultra)

  // Compact survey mode
  let compact = null
  if (hasSurvey) {
    let mood = 'sleep'
    let line = 'Idle · ready'
    if (isWorking) {
      mood = isUltra ? 'ultra' : 'run'
      line = [
        isUltra ? '⚡ ULTRACODE' : '',
        short(titleNowFromState(state), 50),
        m.total ? `step ${m.step} of ${m.total}` : '',
        `${m.pct}%`,
      ]
        .filter(Boolean)
        .join(' · ')
    } else if (bg.any) {
      mood = isUltra ? 'ultra' : 'run'
      const kb = bgKnown(bg, now, last?.answer ?? '', state.jobHistory)
      const what =
        kb?.label ??
        bg.renders[0]?.label ??
        bg.jobs.find(j => !isServer(j) && j.kind !== 'workflow')?.label ??
        bg.helpers[0]?.label ??
        bg.jobs[0]?.label ??
        (bg.wake ? `Claude checks back in ${ago(bg.wake - now)}` : 'Finishing in the background')
      line = [isUltra ? '⚡ ULTRACODE' : '', `⏳ ${short(what, 50)}`, kb ? `${kb.pct}%` : ''].filter(Boolean).join(' · ')
    } else if (last) {
      const justDone = last.outcome === 'done' && now - (last.finishedAt ?? 0) < VICTORY_MS
      mood = last.outcome === 'problem' ? 'tired' : justDone ? 'victory' : 'sleep'
      const head =
        last.outcome === 'problem'
          ? '✖ stopped on a problem'
          : last.outcome === 'paused'
            ? '⏸ paused'
            : `${justDone ? '🎉' : '✔'} finished`
      line = [head, last.summary ? short(last.summary, 90) : ''].filter(Boolean).join(' · ')
    }
    compact = {
      mood,
      mascotSvg: mascotSvg(mood, 35, 25),
      mascotAlt: mascotAlt(mood),
      mascotGlyph: T(mascotGlyph(mood, Math.floor(now / 1000))),
      text: T(line),
      isError: Boolean(last?.outcome === 'problem' && !isWorking),
    }
  }

  // Details view (steps, outputs, pictures, renders)
  const buildDetails = (full = false, includeOutputs = true) => {
    const list = (state.log ?? []).filter(x => x.kind !== 'internal' && !x.agent)
    const pics = state.pictures ?? []
    const jobs = state.renders ?? []
    const outs = state.outputs ?? []
    const picsLeft = pics.filter(x => !outs.some(o => pathKey(o.path) === pathKey(x)))
    const steps = p.steps.length ? p.steps : [{ content: '', status: 'in_progress' }]
    const doneSteps = p.steps.filter(s => s.status === 'completed').length
    const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/\ba\s+(file|command|skill|web page|helper agent)\b/i, '$1') : '')
    return {
      stepsHeading: p.steps.length ? T(`Steps (${doneSteps}/${p.steps.length} done)`) : '',
      outputs: includeOutputs && outs.length ? buildOutputs(outs) : null,
      pictures: picsLeft.slice(0, 5).map(path => ({
        path,
        name: T(path.split(/[\\/]/).pop() ?? path),
      })),
      renders: jobs.slice(0, 3).map(r => ({
        id: r.id,
        status: r.status,
        text: T(
          `${r.status === 'running' ? '●' : r.status === 'done' ? '✔' : '✖'} ${r.label}  ${ago((r.endedAt || now) - r.startedAt)}${r.total > 0 ? ` · ${r.done}/${r.total}` : ''}`,
        ),
      })),
      steps: steps.map((step, idx) => {
        const entries = list.filter(x => x.step === step.content)
        const work = entries.filter(x => x.kind !== 'note')
        const notes = entries.filter(x => x.kind === 'note').slice(-2)
        const errors = work.filter(x => x.state === 'error')
        const first = entries[0]?.at
        const lastAt = step.status === 'in_progress' ? now : entries[entries.length - 1]?.at
        const took = first && lastAt ? ago(lastAt - first) : ''
        const icon = step.status === 'completed' ? '✔' : step.status === 'in_progress' ? '▶' : '○'
        const titleText = step.content || step.text || step.step || T('This request')
        const tookText = took ? T(`  ${took}`) : ''
        return {
          icon,
          title: titleText,
          text: p.steps.length ? `${icon} ${idx + 1}. ${titleText}${tookText}` : `${icon} ${titleText}${tookText}`,
          status: step.status,
          took: tookText,
          summary: work.length ? T(`   ${summarize(work)}.`) : '',
          notes: notes.map(n => T(`   → ${short(oneLine(firstSentence(n.detail) || n.detail), 96)}`)),
          hiccups: errors.length
            ? T(`   ${errors.length === 1 ? '1 hiccup' : `${errors.length} hiccups`}: ${short(oneLine(errors[errors.length - 1].detail || errors[errors.length - 1].action), 90)}`)
            : '',
        }
      }),
      actionsHeading: T('Recent actions'),
      actions: list
        .filter(x => x.kind !== 'note')
        .slice(-6)
        .map(x => ({
          state: x.state,
          text: T(short(oneLine(`${cap(x.action)}${x.detail ? `: ${x.detail}` : ''}`), 96)),
        })),
    }
  }

  const buildOutputs = outs => {
    const order = ['video', 'image', 'audio', 'doc', 'file']
    const sorted = [...filterDismissedFiles(outs ?? [], state)].sort(
      (x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || x.at - y.at,
    )
    return {
      heading: T('Made in this task'),
      items: sorted.map(o => {
        const pNorm = normalizeOsPath(o.path)
        const parts = pNorm.split(/[\\/]/)
        const name = parts.pop() ?? pNorm
        const dir = parts.slice(-2).join('\\')
        const { kind: badgeKind, badge } = fileBadgeInfo(pNorm, false)
        return {
          path: pNorm,
          kind: o.kind,
          badgeKind,
          badge,
          icon: KIND_ICON[o.kind] || '📦',
          name,
          tailPath: formatTailPath(pNorm, false, 52),
          editedTag: o.how === 'edited' ? T('  (edited)') : '',
          meta: T(`${o.desc} · …\\${dir}`),
        }
      }),
    }
  }

  const buildTelemetry = () => {
    const t = state.telemetry || {}
    const ctx = Number(t.contextTokens) || 0
    const out = Number(t.totalOutputTokens) || 0
    const cache = Number(t.cacheHitPct) || 0
    const calls = Number(t.totalCalls) || (state.activity?.calls || 0)
    const contextWarn = ctx >= 800_000 ? 'high' : ctx >= 600_000 ? 'warn' : ''
    if (!t.model && !ctx && !out && !calls) return null
    return {
      model: t.model || '',
      contextTokens: ctx,
      contextText: ctx > 0 ? `${formatTokens(ctx)} ctx` : '',
      cacheText: cache > 0 ? `${cache}% cache` : '',
      outputText: out > 0 ? `${formatTokens(out)} out` : '',
      callsText: calls > 0 ? `${calls} actions` : '',
      contextWarn,
    }
  }
  const telemetryView = buildTelemetry()

  const buildStepSegments = () => {
    if (!p.steps.length) return null
    const done = p.steps.filter(s => s.status === 'completed').length
    return {
      done,
      total: p.steps.length,
      countText: T(`${done}/${p.steps.length} steps`),
      items: p.steps.map(s => ({
        status: s.status === 'completed' ? 'done' : s.status === 'in_progress' ? 'now' : 'todo',
        title: short(oneLine(s.content ?? s.text ?? ''), 60),
      })),
    }
  }
  const stepSegmentsView = buildStepSegments()

  const buildActivityFeed = () => {
    const agentLabels = new Map((state.agents ?? []).map(ag => [ag.id, ag.label]))
    return (state.log ?? [])
      .filter(x => x.kind !== 'internal' && x.kind !== 'note')
      .slice(-40)
      .reverse()
      .slice(0, 24)
      .map(x => ({
        id: x.id,
        at: x.at || now,
        ageText: T(`${ago(now - (x.at || now))}`),
        action: T(short(oneLine(x.action || ''), 48)),
        detail: short(oneLine(x.detail || ''), 76),
        kind: x.kind || 'other',
        state: x.state || 'ok',
        agentLabel: x.agent ? agentLabels.get(x.agent) || '' : '',
      }))
  }
  const activityFeedView = buildActivityFeed()
  const allOutputsView = (state.outputs ?? []).length ? buildOutputs(state.outputs) : null

  const buildSkills = () => {
    const list = state.skills ?? []
    if (!list.length) return []
    return list.slice(0, 12).map(s => ({
      id: s.id,
      label: s.label,
      kind: s.kind === 'command' ? 'command' : 'skill',
      icon: s.kind === 'command' ? '⚡' : '🧩',
    }))
  }
  const skillsView = buildSkills()

  const buildHelpers = () => {
    const helpers = state.agents ?? []
    if (!helpers.length) return null
    const focused = state.focus
    const sel = helpers.find(x => x.id === focused)
    const selLog = sel ? (state.log ?? []).filter(x => x.agent === sel.id && x.kind !== 'internal') : []
    const done = helpers.filter(x => x.status !== 'running').length
    const shortTypeBadge = raw => {
      const t = String(raw || '').trim()
      if (!t || t === 'self') return ''
      return t.replace(/^teamwork_/, '').replace(/_/g, ' ')
    }
    return {
      headerCount: T(`${helpers.length - done} working · ${done} done`),
      items: helpers.map(x => {
        const mood = x.status === 'running' ? 'run' : x.status === 'failed' ? 'tired' : 'sleep'
        const what =
          x.status === 'running'
            ? [x.lastAction, x.lastDetail].filter(Boolean).join(': ')
            : x.status === 'failed'
              ? 'stopped on a problem'
              : `done in ${ago((x.endedAt || now) - x.startedAt)}`
        const pct = agentPct(x)
        const depth = Math.max(1, Number(x.depth) || 1)
        const typeBadge = shortTypeBadge(x.typeName)
        const indentPrefix = depth > 1 ? '↳ ' : ''
        return {
          id: x.id,
          focused: x.id === focused,
          label: x.label,
          depth,
          typeName: x.typeName || '',
          typeBadge,
          mood,
          mascotSvg: mascotSvg(mood, 28, 20),
          mascotAlt: mascotAlt(mood),
          miniBarSvg: barSvg(pct, x.status === 'failed', false, false, false, 64, 6),
          pct,
          status: x.status,
          meta: T(`· ${short(what, 70)} · ${x.calls} actions`),
          buttonText: `${x.id === focused ? '▾ ' : '▸ '}${indentPrefix}${x.label} ${T(`· ${short(what, 70)} · ${x.calls} actions`)}`,
        }
      }),
      selected: sel
        ? {
            id: sel.id,
            summary: T(
              `   ${summarize(selLog) || 'No actions yet'}.${sel.hiccups ? ` ${sel.hiccups} hiccup${sel.hiccups > 1 ? 's' : ''}.` : ''}`,
            ),
            entries: selLog
              .slice(-5)
              .reverse()
              .map(x => ({
                state: x.state,
                text: T(
                  `   ${x.state === 'running' ? '●' : x.state === 'error' ? '·' : '✔'} ${x.action}${x.detail ? `: ${x.detail}` : ''} · ${ago(now - x.at)} ago`,
                ),
              })),
          }
        : null,
    }
  }

  const keyFilesView = dedupeKeyFiles(filterDismissedFiles(state.keyFiles ?? [], state), 5).map(f => {
    const pNorm = normalizeOsPath(f.path)
    const fileName = pNorm.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? pNorm
    const rawTitle = String(f.label || fileName).trim()
    const { kind, badge } = fileBadgeInfo(pNorm, Boolean(f.isDir))
    const tailPath = formatTailPath(pNorm, Boolean(f.isDir), 52)
    return {
      path: pNorm,
      isDir: Boolean(f.isDir),
      kind,
      badge,
      title: T(rawTitle),
      fileName,
      tailPath,
      label: T(`${f.isDir ? '📁' : '⭐'} ${rawTitle}`),
      shortPath: T(tailPath),
    }
  })

  // 1. Live Working Mode
  const buildClaudeBar = () => {
    const runs = state.claudeRuns ?? []
    const activeRuns = runs.filter(r => r.status === 'running')
    const activeRun = activeRuns.sort((a, b) => (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0))[0]
    const recentRun = [...runs]
      .filter(r => r.status !== 'running' && r.endedAt && now - r.endedAt < CLAUDE_VICTORY_MS)
      .sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))[0]
    const run = activeRun || recentRun
    if (!run) return null
    const isCWorking = run.status === 'running'
    const isCProblem = run.status === 'failed'
    const elapsed = Math.max(0, (isCWorking ? now : run.endedAt || now) - (run.startedAt || now))
    const hist = (state.claudeHistory ?? []).map(h => h.ms).filter(ms => ms >= 2000)
    const expectedMs = hist.length ? median(hist) : 45000
    const hasExactPct = typeof run.pct === 'number' && Number.isFinite(run.pct) && run.pct >= 0
    let pct = hasExactPct ? Math.max(0, Math.min(100, Math.round(run.pct))) : 100
    if (!hasExactPct) {
      if (isCProblem) {
        pct = Math.min(92, Math.max(12, Math.round((elapsed / Math.max(expectedMs, 10000)) * 90)))
      } else if (isCWorking) {
        const f = elapsed / Math.max(expectedMs, 12000)
        pct = Math.max(
          6,
          Math.min(95, Math.round(f < 0.85 ? f * 100 : 85 + 10 * (1 - Math.exp(-(f - 0.85) * 2.5)))),
        )
      }
    } else if (!isCWorking && !isCProblem && run.pct === 0) {
      pct = 100
    }
    const remMs = isCWorking && !hasExactPct && expectedMs > elapsed ? expectedMs - elapsed : 0
    const timeMeta = [ago(elapsed), remMs >= 2000 ? `~${ago(remMs)} left` : ''].filter(Boolean).join(' · ')
    const workersMeta =
      run.workersWorking > 0
        ? `${run.workersWorking}/${run.workersTotal || run.workersWorking} workers`
        : run.workersTotal > 0
          ? `${run.workersTotal} workers`
          : ''
    const skillsMeta = Array.isArray(run.skills) && run.skills.length ? run.skills.slice(0, 2).join(' ') : ''
    const badge = [run.model, run.stepsText, workersMeta, skillsMeta, run.mode].filter(Boolean).join(' · ')
    const cmood = isCProblem ? 'tired' : isCWorking ? 'run' : 'victory'
    const titleText = short(oneLine(run.label || 'Claude Code'), 52)
    const statusText = short(
      oneLine(run.action || (isCProblem ? 'Stopped on a problem' : isCWorking ? 'Working in Claude Code' : 'Finished')),
      92,
    )
    return {
      id: run.id,
      source: run.source || 'bridge',
      isWorking: isCWorking,
      isProblem: isCProblem,
      mood: cmood,
      mascotSvg: claudeMascotSvg(cmood, 38, 25),
      mascotAlt: claudeMascotAlt(cmood),
      barSvg: claudeBarSvg(pct, isCProblem, isCWorking, 240, 12),
      title: T(`Claude Code · ${titleText}`),
      badge,
      pct,
      pctText: isCWorking && !hasExactPct ? `~${pct}%` : `${pct}%`,
      timeMeta: T(timeMeta),
      status: T(statusText),
    }
  }
  const claudeBar = buildClaudeBar()

  const buildAgyDelegations = () => {
    const list = (state.agyDelegations ?? [])
      .filter(r => r.status === 'running' || (r.endedAt && now - r.endedAt < CLAUDE_VICTORY_MS))
      .sort((a, b) => (a.status === 'running' ? -1 : 1) - (b.status === 'running' ? -1 : 1) || (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0))
      .slice(0, 3)
    return list.map(run => {
      const isDWorking = run.status === 'running'
      const isDProblem = run.status === 'failed'
      const elapsed = Math.max(0, (isDWorking ? now : run.endedAt || now) - (run.startedAt || now))
      const expectedMs = /high/i.test(run.model || '') ? 140000 : /low/i.test(run.model || '') ? 60000 : 100000
      let pct = 100
      if (isDProblem) {
        pct = Math.min(92, Math.max(12, Math.round((elapsed / expectedMs) * 90)))
      } else if (isDWorking) {
        const f = elapsed / expectedMs
        pct = Math.max(
          8,
          Math.min(95, Math.round(f < 0.85 ? f * 100 : 85 + 10 * (1 - Math.exp(-(f - 0.85) * 2.5)))),
        )
      }
      const dmood = isDProblem ? 'tired' : isDWorking ? 'run' : 'victory'
      const shortModel = String(run.model || 'gemini-4-carbon-medium')
        .replace(/^gemini-4-carbon-/i, 'Carbon ')
        .replace(/^gemini-3\.8-flash-/i, 'Flash ')
      const badge = [shortModel, run.steps ? `${run.steps} steps` : '', run.mode].filter(Boolean).join(' · ')
      const timeMeta = [ago(elapsed), run.convId ? `chat ${run.convId.slice(0, 8)}` : ''].filter(Boolean).join(' · ')
      return {
        id: run.id,
        convId: run.convId || '',
        monitorPath: run.monitorPath || '',
        isWorking: isDWorking,
        isProblem: isDProblem,
        mood: dmood,
        mascotSvg: mascotSvg(dmood, 38, 25),
        mascotAlt: mascotAlt(dmood),
        barSvg: barSvg(pct, isDProblem, isDWorking, false, false, 240, 12),
        title: T(`Gemini Delegation · ${short(oneLine(run.label || 'Antigravity'), 48)}`),
        badge,
        pct,
        pctText: isDWorking ? `~${pct}%` : `${pct}%`,
        timeMeta: T(timeMeta),
        status: T(short(oneLine(run.action || (isDProblem ? 'Stopped on a problem' : isDWorking ? 'Working in Antigravity' : 'Done')), 92)),
      }
    })
  }
  const agyDelegations = buildAgyDelegations()

  const buildStepStrip = () => {
    if (!p.steps.length || p.steps.length < 2 || state.expanded) return null
    const curIdx = p.steps.findIndex(s => s.status === 'in_progress')
    const anchor = curIdx >= 0 ? curIdx : Math.max(0, p.steps.findIndex(s => s.status !== 'completed'))
    const start = Math.max(0, Math.min(Math.max(0, p.steps.length - 4), anchor - 1))
    return p.steps.slice(start, start + 4).map(s => {
      const st = s.status === 'completed' ? 'done' : s.status === 'in_progress' ? 'now' : 'todo'
      const icon = st === 'done' ? '✔' : st === 'now' ? '▶' : '○'
      return { state: st, label: T(`${icon} ${short(oneLine(s.content ?? s.text), 26)}`) }
    })
  }

  if (isWorking) {
    const cur = p.steps.find(s => s.status === 'in_progress')
    const helpers = state.agents ?? []
    const working = helpers.filter(x => x.status === 'running').length
    const title = [short(oneLine(titleNowFromState(state)), 64), m.total ? `step ${m.step} of ${m.total}` : '']
      .filter(Boolean)
      .join(' · ')
    const activeAction = a.calls && a.lastAction && a.lastAction !== 'thinking' ? oneLine(a.lastAction) : ''
    const curStepLine = cur?.content ? oneLine(cur.content) : ''
    const primaryActionParts = [
      curStepLine || (a.calls ? oneLine(a.lastAction) : 'Getting started'),
      curStepLine && activeAction && activeAction !== curStepLine ? activeAction : '',
    ].filter(Boolean)
    const timeMeta = [ago(now - (a.turnAt || now)), m.eta ? `~${m.eta.replace(/^about\s+/i, '')}` : '']
      .filter(Boolean)
      .join(' · ')
    const status = stalled
      ? `⚠ No new action for ${ago(now - a.lastAt)}: long job or stuck`
      : isBig && bad
        ? `✖ ${oneLine(bad.title)} (${a.failStreak ?? 0} times in a row)`
        : [...primaryActionParts, working ? `${working} helper${working > 1 ? 's' : ''} working` : '']
            .filter(Boolean)
            .join(' · ')
    const said = [...(state.log ?? [])].reverse().find(x => x.kind === 'note' && !x.agent)
    const thoughtText = state.lastThought ? T(`💭 ${short(oneLine(firstSentence(state.lastThought)), 140)}`) : ''
    const saidText = said ? T(`💬 ${short(oneLine(firstSentence(said.detail)), 140)}`) : ''
    const saidIsFresher = Boolean(saidText && (said?.at ?? 0) >= (state._lastThoughtAt ?? 0))
    const liveBubble = saidIsFresher
      ? { kind: 'said', text: saidText, raw: said.detail }
      : thoughtText
        ? { kind: 'thought', text: thoughtText, raw: state.lastThought }
        : saidText
          ? { kind: 'said', text: saidText, raw: said.detail }
          : null
    const wfLines = (state.bgJobs ?? [])
      .filter(j => j.kind === 'workflow' && now - j.startedAt < BG_MAX_MS)
      .slice(-2)
      .map(j => T(`🔀 ${short(oneLine(j.label), 60)} · ${ago(now - j.startedAt)}. ${oneLine(workflowDetail(j, helpers, now))}`))
    const hiccupNote =
      !isBig && (a.hiccups ?? 0) > 0
        ? T(`${a.hiccups === 1 ? '1 hiccup' : `${a.hiccups} hiccups`}, Claude is handling it`)
        : ''
    const kb = isBig ? undefined : bgKnown(bg, now, '', state.jobHistory)
    const useKbOnMainBar = Boolean(kb && kb.pct > 0 && m.total === 0)
    const blue = isUltra ? '#A78BFA' : '#60A5FA'
    const barPct = useKbOnMainBar ? kb.pct : m.pct
    const pctText = T(useKbOnMainBar ? [`${kb.pct}%`, kb.left].filter(Boolean).join(' · ') : `${m.pct}%`)
    const pctColor = useKbOnMainBar ? blue : isUltra && !isBig ? '#FFC94A' : isBig ? RED : GREEN
    const bgLine = kb ? T(`⏳ In the background: ${short(oneLine(kb.label), 60)}${kb.pct > 0 ? ` (${kb.pct}%)` : ''}`) : ''
    const mood = isBig ? 'tired' : isUltra ? 'ultra' : 'run'
    const jobsNow = (state.renders ?? []).slice(0, 4)
    const runningRenders = jobsNow.filter(r => r.status === 'running')
    const collapsedRenders = runningRenders.length === 0 && !state.expanded

    return {
      uiVersion: '1.0.0',
      mode: 'live',
      lang: state.lang,
      isCompact,
      compact,
      mood,
      mascotSvg: mascotSvg(mood, 56, 36),
      mascotAlt: mascotAlt(mood),
      mascotGlyph: T(mascotGlyph(mood, 0)),
      ultraBadge: isUltra && !isBig ? '⚡ ULTRACODE · SUPER MODE' : '',
      title: T(title),
      barPct,
      barSvg: barSvg(barPct, isBig, true, isUltra, useKbOnMainBar, 320, 18),
      barAlt: useKbOnMainBar ? `${kb.pct}% done` : `${m.pct}% done`,
      pctText,
      pctColor,
      timeMeta: T(timeMeta),
      telemetry: telemetryView,
      stepSegments: stepSegmentsView,
      stepStrip: buildStepStrip(),
      skills: skillsView,
      allOutputs: allOutputsView,
      activityFeed: activityFeedView,
      claudeBar,
      agyDelegations,
      bgLine,
      status: T(status),
      startedAt: a.turnAt || now,
      actionLabel: T(primaryActionParts.join(' · ')),
      eta: m.eta ? T(m.eta) : '',
      helpersWorkingText: working ? T(`${working} helper${working > 1 ? 's' : ''} working`) : '',
      isBig,
      badDetail: isBig && bad && !stalled ? T(short(oneLine(bad.text), 140)) : '',
      hiccupNote,
      wfLines,
      thinking: thoughtText,
      said: saidText,
      saidRaw: said ? said.detail : '',
      liveBubble,
      expanded: Boolean(state.expanded),
      helpers: buildHelpers(),
      renders: jobsNow.length
        ? {
            collapsed: collapsedRenders,
            summaryText: T(`✔ Renders · ${jobsNow.length} completed`),
            runningCount: T(`${runningRenders.length} running`),
            items: jobsNow.map(r => {
              const rPct = renderPct(r, now)
              return {
                id: r.id,
                status: r.status,
                pct: rPct,
                miniBarSvg: barSvg(rPct, r.status === 'failed', false, false, false, 64, 6),
                text: T(
                  `${rPct}% · ${short(oneLine(r.label), 50)} · ${r.status === 'running' ? ago(now - r.startedAt) : r.status}${r.total > 0 ? ` · ${r.done}/${r.total}` : ''}`,
                ),
              }
            }),
          }
        : null,
      details: state.expanded ? buildDetails(false) : null,
      cardDetails: buildDetails(false),
      keyFiles: keyFilesView,
      labels: {
        copy: T('Copy'),
        details: T(state.expanded ? 'Hide details' : 'Details'),
        showDetails: T('Details'),
        hideDetails: T('Hide details'),
        collapseBottom: T('▴ Hide details'),
        open: T('Open'),
        folder: T('Folder'),
        copyPath: T('Copy path'),
        pictures: T('Pictures'),
        renders: T('Renders'),
        helpers: T('Helpers'),
      },
    }
  }

  // 2. Background Work Mode (reply ended, work continues)
  if (bg.any && last?.outcome !== 'problem') {
    const allHelpers = state.agents ?? []
    const wfs = bg.jobs.filter(j => j.kind === 'workflow')
    const inWf = new Set(wfs.flatMap(j => workflowAgents(j, allHelpers).map(x => x.id)))
    const hist0 = state.helperHistory ?? []
    const unlinkedRenders = bg.renders.filter(r => !bg.jobs.some(j => isSameBgRender(r, j)))
    const lines = [
      ...unlinkedRenders.map(r => `● ${short(r.label, 60)} · ${r.total > 0 ? `${r.done}/${r.total} · ` : ''}${ago(now - r.startedAt)}`),
      ...bg.jobs.flatMap(j => {
        const linkedRender = bg.renders.find(r => isSameBgRender(r, j))
        const displayLabel = linkedRender?.label ? short(linkedRender.label, 65) : j.label
        const nums = j.total ? `${j.done ?? 0}/${j.total} · ` : j.done !== undefined ? `frame ${j.done} · ` : ''
        const quiet = j.lastOutputAt ? now - j.lastOutputAt : 0
        const alive = isServer(j)
          ? ' · 🟢 listening (silence is normal)'
          : j.lastOutputAt
            ? quiet > BG_STALL_MS
              ? ` · ⚠ silent for ${ago(quiet)}`
              : ` · last output ${ago(quiet)} ago`
            : j.outputPath
              ? ' · no output yet'
              : ''
        const head = `● ${j.kind === 'watcher' ? 'Watching: ' : j.kind === 'workflow' ? 'Workflow: ' : ''}${displayLabel} · ${nums}${ago(now - j.startedAt)}${alive}`
        if (j.kind === 'workflow') return [head, `   ↳ ${workflowDetail(j, allHelpers, now)}`]
        const tname = j.target ? j.target.split(/[\\/]/).pop() : ''
        const grow = j.target
          ? j.targetSize
            ? `   ↳ writing ${tname} · ${sizeText(j.targetSize)}${j.targetGrewAt && now - j.targetGrewAt < 60000 ? ', growing' : j.targetGrewAt ? `, unchanged ${ago(now - j.targetGrewAt)}` : ''}`
            : `   ↳ ${tname} not written yet`
          : ''
        return [head, ...(grow ? [grow] : []), ...(!j.total && j.lastLine ? [`   ↳ ${j.lastLine}`] : [])]
      }),
      ...bg.helpers
        .filter(x => !inWf.has(x.id))
        .flatMap(x => [
          `● Helper: ${short(x.label, 60)} · ~${helperEstimate(x, hist0, now).pct}% · ${x.calls ?? 0} actions · ${ago(now - (x.startedAt ?? now))}`,
          `   ↳ ${helperEstimate(x, hist0, now).how}`,
          `   ↳ now: ${[x.lastAction || 'thinking', x.lastDetail].filter(Boolean).join(': ')}${x.lastAt ? ` (${ago(now - x.lastAt)} ago)` : ''}`,
        ]),
    ].slice(0, 3)

    const team = wfs.length ? wfs.flatMap(j => workflowAgents(j, allHelpers)) : bg.helpers
    const isTeam = wfs.length > 0 || bg.helpers.length > 0
    const teamDone = team.filter(x => x.status !== 'running').length
    const lastNote = [...(state.log ?? [])].reverse().find(x => x.kind === 'note' && !x.agent)?.detail ?? ''
    const kb = bgKnown(bg, now, [lastNote, last?.answer ?? '', last?.summary ?? ''].join('\n'), state.jobHistory)
    const ests = team.filter(x => x.status === 'running').map(x => ({ x, est: helperEstimate(x, hist0, now) }))
    const knownT = isTeam && team.length > 0 && (ests.length > 0 || teamDone > 0)
    const known = Boolean(kb) || knownT
    const teamPct = knownT
      ? Math.min(99, Math.round((teamDone * 100 + ests.reduce((n, o) => n + o.est.pct, 0)) / team.length))
      : 0
    const slowest = [...ests].sort((p1, q1) => p1.x.startedAt - q1.x.startedAt)[0]?.est
    const pct = kb ? kb.pct : teamPct
    const tone = isUltra ? '#A78BFA' : '#60A5FA'

    const items = [
      ...(kb ? [{ text: kb.label, at: now }] : []),
      ...unlinkedRenders.filter(r => r.label !== kb?.label).map(r => ({ text: r.label, at: r.startedAt })),
      ...bg.jobs
        .filter(j => {
          if (isServer(j) || j.kind === 'workflow') return false
          const linkedRender = bg.renders.find(r => isSameBgRender(r, j))
          return !kb || (j.label !== kb.label && linkedRender?.label !== kb.label)
        })
        .map(j => {
          const linkedRender = bg.renders.find(r => isSameBgRender(r, j))
          return { text: linkedRender?.label || j.label, at: j.startedAt }
        }),
      ...bg.helpers.filter(x => !inWf.has(x.id)).map(x => ({ text: `${x.label}${x.lastAction ? ` · ${x.lastAction}` : ''}`, at: x.startedAt ?? now })),
      ...wfs.map(j => ({ text: `${j.label} · ${workflowDetail(j, allHelpers, now)}`, at: j.startedAt })),
      ...bg.jobs.filter(j => isServer(j) && j.label !== kb?.label).map(j => ({ text: `${j.label} (listening)`, at: j.startedAt })),
    ]
    const main = items[0]
    const more = items.length > 1 ? ` (+${items.length - 1} more)` : ''
    const head = main
      ? `⏳ ${short(main.text, 60)}${more}`
      : bg.wake
        ? `⏳ Claude checks back in ${ago(bg.wake - now)}`
        : '⏳ Finishing in the background'
    const leftText = known
      ? kb
        ? [`${kb.guess ? '~' : ''}${pct}%`, kb.left].filter(Boolean).join(' · ')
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
        : ''
    const back = bg.wake ? `Claude checks back in ${ago(bg.wake - now)}` : 'Claude picks it up by itself when it ends'
    const mood = isUltra ? 'ultra' : 'run'
    const translatedLines = lines.map(l => T(l))
    const copyPayload = [T(head), ...translatedLines, last?.answer || last?.summary || ''].filter(Boolean).join('\n')

    return {
      uiVersion: '1.0.0',
      mode: 'background',
      lang: state.lang,
      isCompact,
      compact,
      mood,
      mascotSvg: mascotSvg(mood, 56, 36),
      mascotAlt: mascotAlt(mood),
      mascotGlyph: T(mascotGlyph(mood, Math.floor(now / 1000))),
      ultraBadge: isUltra ? '⚡ ULTRACODE · SUPER MODE' : '',
      head: T(oneLine(head)),
      tone,
      barPct: known ? pct : 100,
      barSvg: barSvg(known ? pct : 100, false, true, isUltra, true, 320, 18),
      barAlt: known ? `${pct}% done` : isTeam ? 'agents working' : 'still working',
      leftText: T(leftText),
      telemetry: telemetryView,
      stepSegments: stepSegmentsView,
      skills: skillsView,
      allOutputs: allOutputsView,
      activityFeed: activityFeedView,
      claudeBar,
      agyDelegations,
      lines: translatedLines,
      backNote: T(`${back} · you can keep chatting`),
      lastSummary: last?.summary ? T(`Last update: ${last.summary}`) : '',
      copyPayload,
      expanded: Boolean(state.expanded),
      helpers: buildHelpers(),
      details: state.expanded ? buildDetails(true) : null,
      cardDetails: buildDetails(true),
      keyFiles: keyFilesView,
      labels: {
        copy: T('Copy'),
        details: T(state.expanded ? 'Hide details' : 'Details'),
        showDetails: T('Details'),
        hideDetails: T('Hide details'),
        collapseBottom: T('▴ Hide details'),
        open: T('Open'),
        folder: T('Folder'),
        copyPath: T('Copy path'),
        helpers: T('Helpers'),
        skills: T('Skills'),
      },
    }
  }

  // 3. Idle Mode (nothing run yet, or review hidden)
  if (!last || state.reviewHidden) {
    const mood = 'sleep'
    return {
      uiVersion: '1.0.0',
      mode: 'idle',
      lang: state.lang,
      isCompact,
      compact,
      mood,
      mascotSvg: mascotSvg(mood, 42, 30),
      mascotAlt: mascotAlt(mood),
      mascotGlyph: T(mascotGlyph(mood, Math.floor(now / 1000))),
      text: T(last ? 'Idle · all good' : 'Idle · ready'),
      hasLast: Boolean(last),
      claudeBar,
      agyDelegations,
      showSummaryLabel: T('Show summary'),
      keyFiles: keyFilesView,
      labels: {
        open: T('Open'),
        folder: T('Folder'),
      },
    }
  }

  // 4. Review / Victory / Problem Mode
  const isProblem = last.outcome === 'problem'
  const justDone = last.outcome === 'done' && now - (last.finishedAt ?? 0) < VICTORY_MS
  const mood = isProblem ? 'tired' : justDone ? 'victory' : 'sleep'
  const lastPct = last.total ? Math.round((last.done / last.total) * 100) : last.outcome === 'paused' ? 0 : 100
  const pct = justDone ? 100 : isProblem || last.outcome === 'paused' ? lastPct : 0
  const head = last.title ? `${short(last.title, 50)} · ` : ''
  const steps = last.total ? `${last.done}/${last.total} steps` : 'done'
  const hic = last.hiccups ? ` · ${last.hiccups === 1 ? '1 hiccup' : `${last.hiccups} hiccups`} handled` : ''
  const line = isProblem
    ? `✖ ${head}stopped on a problem${last.total ? ` at step ${Math.min(last.done + 1, last.total)}/${last.total}` : ''}`
    : last.outcome === 'paused'
      ? `⏸ ${head}paused${last.total ? ` at ${steps}` : ''}${last.took ? ` after ${ago(last.took)}` : ''}`
      : `${justDone ? '🎉' : '✔'} ${head}finished${last.total ? ` ${steps}` : ''}${last.took ? ` in ${ago(last.took)}` : ''}${hic}`

  const outs = state.outputs ?? []
  const copySummaryPayload = [
    last.answer || last.summary || line,
    outs.length ? `\nFiles made:\n${outs.map(o => `- ${o.path}  (${o.desc})`).join('\n')}` : '',
  ]
    .join('\n')
    .trim()

  return {
    uiVersion: '0.33.0',
    mode: 'review',
    lang: state.lang,
    isCompact,
    compact,
    mood,
    mascotSvg: mascotSvg(mood, 50, 32),
    mascotAlt: mascotAlt(mood),
    mascotGlyph: T(mascotGlyph(mood, Math.floor(now / 1000))),
    outcome: last.outcome,
    isProblem,
    justDone,
    line: T(oneLine(line)),
    pct,
    barSvg: barSvg(pct, isProblem, false, false, false, 180, 9),
    barAlt: `${pct}% done`,
    pctLabel: T(
      justDone || isProblem
        ? `${pct}%`
        : last.outcome === 'paused'
          ? last.total
            ? `${pct}%`
            : '0% · ready to continue'
          : '0% · ready for the next task',
    ),
    claudeBar,
    agyDelegations,
    telemetry: telemetryView,
    stepSegments: stepSegmentsView,
    skills: skillsView,
    allOutputs: allOutputsView,
    activityFeed: activityFeedView,
    summary: last.summary ? T(oneLine(last.summary)) : '',
    badDetail: isProblem && bad ? T(short(`${bad.title}: ${bad.text}`, 140)) : '',
    outputsCount: outs.length,
    outputsButtonLabel: outs.length ? T(`📦 Outputs (${outs.length})`) : '',
    outputsSummaryLine: outs.length ? T(outputsLine(outs)) : '',
    outputsOpen: Boolean(state.outputsOpen),
    reviewOpen: Boolean(state.reviewOpen),
    outputsView: state.outputsOpen && outs.length ? buildOutputs(outs) : null,
    details: state.reviewOpen ? buildDetails(true, false) : null,
    cardDetails: buildDetails(true, false),
    helpers: (state.agents ?? []).length ? buildHelpers() : null,
    copySummaryPayload,
    keyFiles: keyFilesView,
    labels: {
      copy: T('Copy'),
      review: T(state.reviewOpen ? 'Hide review' : 'Review'),
      showDetails: T('Review'),
      hideDetails: T('Hide review'),
      collapseBottom: T('▴ Hide review'),
      hide: T('✕'),
      open: T('Open'),
      folder: T('Folder'),
      copyPath: T('Copy path'),
      helpers: T('Helpers'),
      skills: T('Skills'),
    },
  }
}

// ---------------------------------------------------------------------------
// Antigravity Live Transcript & Task Log Synchronizer
// ---------------------------------------------------------------------------

// Parse Antigravity's task.md checklist if present
export function parseTaskMd(text) {
  const steps = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = line.match(/^\s*[-*]\s*\[([ xX/])\]\s+(.+?)\s*$/)
    if (!m) continue
    const mark = m[1]
    const content = m[2].replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim()
    const status = mark === 'x' || mark === 'X' ? 'completed' : mark === '/' ? 'in_progress' : 'pending'
    steps.push({ content, status })
  }
  return steps
}

// Check whether a conversation transcript already has a visible <agent-embed> for progress-card.html
export function hasTranscriptCardEmbed(appDataDir, conversationId) {
  if (!appDataDir || !conversationId) return false
  const trPath = join(appDataDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl')
  if (!existsSync(trPath)) return false
  try {
    const raw = readFileSync(trPath, 'utf-8')
    if (!raw.includes('progress-card.html')) return false
    for (const l of raw.split('\n')) {
      if (!l.includes('progress-card.html')) continue
      try {
        const step = JSON.parse(l)
        if (step?.type === 'PLANNER_RESPONSE' && /<agent-embed[^>]*progress-card\.html/i.test(String(step.content || ''))) {
          return true
        }
        if (step?.type === 'SYSTEM_MESSAGE' && /<agent-embed[^>]*progress-card\.html/i.test(l)) {
          return true
        }
      } catch {
        // ignore malformed line
      }
    }
  } catch {
    // ignore read error
  }
  return false
}

// Check whether the latest PLANNER_RESPONSE in transcript.jsonl emitted an <agent-embed> tag (few-shot parroting)
export function lastModelMessageHasEmbed(appDataDir, conversationId) {
  if (!appDataDir || !conversationId) return false
  const trPath = join(appDataDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl')
  if (!existsSync(trPath)) return false
  try {
    const lines = readFileSync(trPath, 'utf-8').split('\n')
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i].trim()
      if (!l || !l.includes('PLANNER_RESPONSE')) continue
      try {
        const step = JSON.parse(l)
        if (step?.type === 'PLANNER_RESPONSE') {
          const text = String(step.content || '')
          if (!text.trim()) continue
          return /<agent-embed[^>]*progress-card\.html/i.test(text)
        }
      } catch {
        // ignore malformed line
      }
    }
  } catch {
    // ignore read error
  }
  return false
}

// Check whether the latest PLANNER_RESPONSE had tool calls with empty content (silent "Analyzed..." batch without 1-sentence narration)
export function lastModelStepWasSilentToolBatch(appDataDir, conversationId) {
  if (!appDataDir || !conversationId) return false
  const trPath = join(appDataDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl')
  if (!existsSync(trPath)) return false
  try {
    const lines = readFileSync(trPath, 'utf-8').split('\n')
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i].trim()
      if (!l || !l.includes('PLANNER_RESPONSE')) continue
      try {
        const step = JSON.parse(l)
        if (step?.type === 'PLANNER_RESPONSE') {
          const tcs = Array.isArray(step.tool_calls) ? step.tool_calls : []
          if (!tcs.length) return false
          return !cleanSpokenNote(step.content || '')
        }
      } catch {
        // ignore malformed line
      }
    }
  } catch {
    // ignore read error
  }
  return false
}

const BOILERPLATE_THOUGHT_RE =
  /^(?:i'?m thinking through\b|thinking through how\b|let'?s (?:carefully |first |now |quickly )?(?:think|check|read|look|see|review|examine|inspect|understand|analyze|start)\b|(?:first|next|now),?\s*(?:i (?:need|will|should|want|'m going) to|we (?:need|should)|let'?s)\s+(?:prioritize|address|examine|check|read|look|review|understand|inspect)\b|i need to prioritize\b|the first step is to examine\b|initial hypothesis:\s*understanding the full toolset\b|examining all schemas is necessary\b|further investigation .* is needed\b|to this end,\b|this check ensures\b|rechecking .* is also warranted\b|expectation is the command\b|it'?s crucial to verify every\b|thinking(?:\s+process)?:?$|step\s+\d+\s*:?$)/i

const GENERIC_HEADING_RE = /^(?:thinking|plan|planning|analysis|summary|next steps?|approach|overview|context)$/i

export function extractMeaningfulThought(thinkingText) {
  const raw = String(thinkingText ?? '').trim()
  if (!raw) return ''
  const headingMatches = [...raw.matchAll(/(?:^|\n)\s*\*\*([^*\n]{3,96})\*\*\s*(?=\n|$)/g)]
  for (let h = headingMatches.length - 1; h >= 0; h--) {
    const candidate = plainLine(headingMatches[h][1])
    if (candidate && !GENERIC_HEADING_RE.test(candidate) && !BOILERPLATE_THOUGHT_RE.test(candidate)) {
      return short(firstSentence(candidate), 150)
    }
  }

  const paragraphs = raw
    .replace(/```[\s\S]*?```/g, '\n\n')
    .split(/\n\s*\n+/)
    .map(p => p.trim())
    .filter(Boolean)

  for (let pIdx = paragraphs.length - 1; pIdx >= 0; pIdx--) {
    const cleanedPara = plainLine(paragraphs[pIdx])
    if (!cleanedPara || BOILERPLATE_THOUGHT_RE.test(cleanedPara)) continue
    const sentences = cleanedPara
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"'`(])/)
      .map(s => s.trim())
      .filter(s => s.length >= 12 && !BOILERPLATE_THOUGHT_RE.test(s))
    if (sentences.length > 0) {
      return short(firstSentence(sentences[0]), 150)
    }
  }
  return ''
}

function joinShortItems(items, max = 3) {
  const uniq = [...new Set(items.filter(Boolean))]
  if (!uniq.length) return ''
  if (uniq.length === 1) return uniq[0]
  if (uniq.length === 2) return `${uniq[0]} and ${uniq[1]}`
  if (uniq.length <= max) return `${uniq.slice(0, -1).join(', ')}, and ${uniq[uniq.length - 1]}`
  return `${uniq.slice(0, max).join(', ')} +${uniq.length - max} more`
}

export function describeToolBatch(rawToolCalls = []) {
  const skills = []
  const images = []
  const reads = []
  const edits = []
  const writes = []
  const commands = []
  const searches = []
  const web = []
  const apps = []
  const schemas = []

  for (const tc of rawToolCalls) {
    const { tool, args } = unwrapToolCall(tc?.name || '', unquoteToolArgs(tc?.args))
    if (!tool || AGY_OWN_TOOLS.has(tool) || AGY_PLAN_TOOLS.has(tool)) continue
    if (tool === 'Read' || tool === 'read_file' || tool === 'view_file') {
      const p = str(args.file_path) || str(args.notebook_path) || str(args.Path) || str(args.TargetFile) || str(args.AbsolutePath)
      const sk = p.match(/[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i)
      const mcpSc = p.match(/[\\/]\.gemini[\\/]antigravity[\\/]mcp[\\/]([^\\/]+)[\\/]([^\\/]+)\.json$/i)
      if (sk?.[1]) skills.push(sk[1])
      else if (mcpSc) schemas.push(mcpSc[1].split('_').pop() || mcpSc[1])
      else if (/\.(?:png|jpe?g|webp|gif)$/i.test(p)) images.push(shortFilePathLabel(p))
      else if (p) reads.push(shortFilePathLabel(p))
    } else if (tool === 'Edit' || tool === 'NotebookEdit' || tool === 'edit_file') {
      const p = str(args.file_path) || str(args.notebook_path) || str(args.Path) || str(args.TargetFile)
      if (p) edits.push(shortFilePathLabel(p))
    } else if (tool === 'Write' || tool === 'write_file' || tool === 'write_to_file') {
      const p = str(args.file_path) || str(args.Path) || str(args.TargetFile)
      if (p) writes.push(shortFilePathLabel(p))
    } else if (tool === 'Bash' || tool === 'PowerShell' || tool === 'run_command') {
      commands.push(detailOf(tool, args))
    } else if (tool === 'Grep' || tool === 'Glob' || tool === 'code_search' || tool === 'grep_search' || tool === 'find_by_name') {
      searches.push(detailOf(tool, args) || 'workspace files')
    } else if (tool === 'WebSearch' || tool === 'WebFetch' || tool === 'search_web' || tool === 'read_url_content') {
      web.push(detailOf(tool, args) || 'web references')
    } else if (/blender/i.test(tool)) {
      apps.push('Blender')
    } else if (/aftereffects/i.test(tool)) {
      apps.push('After Effects')
    } else if (tool === 'Agent' || tool === 'invoke_subagent' || tool === 'swarm') {
      apps.push(detailOf(tool, args) || 'helper agent')
    }
  }

  let activeLabel = ''
  let afterLabel = ''
  const clauses = []

  if (commands.length) {
    activeLabel = `Running: ${short(commands[0], 54)}`
    afterLabel = `Reviewing: ${short(commands[0], 50)}`
    clauses.push(`running ${joinShortItems(commands, 2)}`)
  }
  if (apps.length) {
    const appList = joinShortItems(apps, 2)
    if (!activeLabel) activeLabel = `Working live in ${appList}`
    if (!afterLabel) afterLabel = `Reviewing live ${appList} output`
    clauses.push(`working live in ${appList}`)
  }
  if (edits.length) {
    const edList = joinShortItems(edits, 2)
    if (!activeLabel) activeLabel = `Editing ${edList}`
    if (!afterLabel) afterLabel = `Analyzing after editing ${edList}`
    clauses.push(`updating ${edList}`)
  }
  if (writes.length) {
    const wrList = joinShortItems(writes, 2)
    if (!activeLabel) activeLabel = `Writing ${wrList}`
    if (!afterLabel) afterLabel = `Analyzing after writing ${wrList}`
    clauses.push(`writing ${wrList}`)
  }
  if (images.length) {
    const imgList = joinShortItems(images, 3)
    if (!activeLabel) activeLabel = `Inspecting ${imgList}`
    if (!afterLabel) afterLabel = `Analyzing ${imgList}`
    clauses.push(`inspecting ${imgList}`)
  }
  if (reads.length) {
    const rdList = joinShortItems(reads, 2)
    if (!activeLabel) activeLabel = `Reading ${rdList}`
    if (!afterLabel) afterLabel = `Analyzing ${rdList}`
    clauses.push(`reading ${rdList}`)
  }
  if (web.length) {
    const wbList = joinShortItems(web, 2)
    if (!activeLabel) activeLabel = `Searching web: ${short(wbList, 48)}`
    if (!afterLabel) afterLabel = `Analyzing web results: ${short(wbList, 44)}`
    clauses.push(`searching the web for ${wbList}`)
  }
  if (searches.length) {
    const srList = joinShortItems(searches, 2)
    if (!activeLabel) activeLabel = `Searching for ${short(srList, 48)}`
    if (!afterLabel) afterLabel = `Analyzing search results for ${short(srList, 44)}`
    clauses.push(`searching for ${srList}`)
  }
  if (skills.length) {
    const skList = joinShortItems(skills, 2)
    if (!activeLabel) activeLabel = `Loading skills: ${skList}`
    if (!afterLabel) afterLabel = `Applying ${skList} rules`
    clauses.unshift(`loading ${skList} ${skills.length > 1 ? 'skills' : 'skill'}`)
  }
  if (!clauses.length && schemas.length) {
    const scList = joinShortItems(schemas, 2)
    activeLabel = `Loading ${scList} tools`
    afterLabel = `Preparing ${scList} calls`
    clauses.push(`loading ${scList} tool definitions`)
  }

  const joined = clauses.slice(0, 2).join(' and ')
  const oneSentence = joined ? `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.` : ''
  return {
    activeLabel: short(activeLabel, 68),
    afterLabel: short(afterLabel, 68),
    oneSentence: short(oneSentence, 150),
  }
}

function cleanSpokenNote(rawText) {
  const stripped = String(rawText ?? '')
    .replace(/<agent-embed[\s\S]*?<\/agent-embed>/gi, ' ')
    .replace(/\[Progress Tracker\]\(sidecar:\/\/[^)]*\)/gi, ' ')
    .replace(/^\s*Mode:\s*[^\r\n]+/im, ' ')
    .replace(/^\s*(?:\*{1,2})?Thinking\s*&\s*Current\s*Action:(?:\*{1,2})?\s*/im, '')
  return plainLine(stripped)
    .replace(/^Mode:\s*\S+\s+/i, '')
    .replace(/^Progress Tracker\s+/i, '')
    .replace(/^Thinking\s*&\s*Current\s*Action:\s*/i, '')
    .trim()
}

function unquoteToolArgs(rawArgs) {
  const out = {}
  for (const [k, v] of Object.entries(rawArgs ?? {})) {
    if (typeof v === 'string') {
      try {
        out[k] = JSON.parse(v)
      } catch {
        out[k] = str(v)
      }
    } else {
      out[k] = v
    }
  }
  return out
}

// Synchronizes tracker state from an Antigravity conversation's transcript.jsonl,
// background task logs, subagent transcripts, native swarm board, and task.md.
export function syncFromAntigravity(state, { appDataDir, conversationId, serverBootAt } = {}) {
  if (!appDataDir || !conversationId) return state
  const convDir = join(appDataDir, 'brain', conversationId)
  const trPath = join(convDir, '.system_generated', 'logs', 'transcript.jsonl')
  if (!existsSync(trPath)) return state

  let text = ''
  try {
    text = readFileSync(trPath, 'utf-8')
  } catch {
    return state
  }

  const lines = text.split('\n').filter(l => l.trim())
  const parsed = []
  for (const l of lines) {
    try {
      const step = JSON.parse(l)
      if (step && typeof step === 'object') parsed.push(step)
    } catch {
      // skip torn final line
    }
  }
  if (!parsed.length) return state

  const effectiveBootAt = serverBootAt !== undefined ? Number(serverBootAt) || 0 : getServerBootAt(appDataDir)

  // Preserve sticky UI & direct-MCP properties across deterministic turn replay
  const savedExpanded = Boolean(state.expanded)
  const savedReviewOpen = Boolean(state.reviewOpen)
  const savedReviewHidden = Boolean(state.reviewHidden)
  const savedOutputsOpen = Boolean(state.outputsOpen)
  const savedFocus = state.focus || ''
  const savedCardInjected = Boolean(state._cardInjected)
  const savedRemindedIdx = state._remindedSilentUserIdx
  const savedDirectPlan = state._directPlan || null
  const savedStopInfo = state._stopInfo || null
  const savedHookInvocation = state._hookInvocation || null
  const savedUnpinned = state._unpinned && typeof state._unpinned === 'object' ? { ...state._unpinned } : {}
  const savedClearedPinsAt = Number(state._clearedPinsAt) || 0
  state._unpinned = savedUnpinned
  state._clearedPinsAt = savedClearedPinsAt
  const savedKeyFiles = dedupeKeyFiles(filterDismissedFiles(state.keyFiles ?? [], state), 5)

  // Reset transient replay collections so stale plan/bgJobs/rows/keyFiles from older tasks never linger
  state.plan = { project: '', steps: [], note: '', updatedAt: 0 }
  state.bgJobs = []
  state.rows = []
  state.keyFiles = []
  state.skills = []
  state.telemetry = { model: '', rawModel: '', contextTokens: 0, totalOutputTokens: 0, cacheHitPct: 0, totalCalls: 0 }
  state.outputs = filterDismissedFiles(state.outputs ?? [], state)
  state.lastThought = ''
  state._lastThoughtAt = 0
  state._lastSaidAt = 0

  let latestModelRaw = ''
  let latestCtxTokens = 0
  let latestCacheRead = 0
  let latestInputRaw = 0
  let sumOutputTokens = 0
  let sumMainCalls = 0

  const skillsMap = new Map()
  const addSkill = (label, kind = 'skill') => {
    const clean = String(label || '').trim()
    if (!clean) return
    const key = `${kind}:${clean.toLowerCase()}`
    if (!skillsMap.has(key)) {
      skillsMap.set(key, { id: key, label: clean, kind })
    }
  }
  const SLASH_CMD_RE = /(?:^|[\s(])(\/(?:teamwork|grill-me|plan|goal|swarm|boost|browser|schedule|learn|compact|progress|plugin|automation))\b/gi
  const collectSlashCommands = rawText => {
    const req = extractUserRequest(rawText)
    for (const m of req.matchAll(SLASH_CMD_RE)) {
      if (m[1]) addSkill(m[1].toLowerCase(), 'command')
    }
  }
  const collectToolSkill = (toolName, rawArgs) => {
    const u = unwrapToolCall(toolName || '', unquoteToolArgs(rawArgs))
    if (u.tool === 'Skill') {
      const sk = str(u.args?.skill) || str(u.args?.name)
      if (sk) addSkill(sk, 'skill')
    } else if (u.tool === 'Read' || u.tool === 'read_file' || u.tool === 'view_file') {
      const p = str(u.args?.file_path) || str(u.args?.Path) || str(u.args?.TargetFile) || str(u.args?.AbsolutePath)
      const sm = p.match(/[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md$/i)
      if (sm?.[1]) addSkill(sm[1], 'skill')
    }
  }

  // Collect all ended task IDs, server-restart notices, and skills/commands across the transcript
  const allEndedIds = new Set()
  let lastRestartNoticeTs = 0
  let lastRestartNoticeIdx = -1
  let lastNonRestartStepTs = 0
  for (let idx = 0; idx < parsed.length; idx++) {
    const st = parsed[idx]
    const stTs = st?.created_at ? Date.parse(st.created_at) || 0 : 0
    const c = String(st?.content || '')
    if (st?.type === 'USER_INPUT' && !c.includes('<SYSTEM_MESSAGE>')) {
      collectSlashCommands(c)
    } else if (st?.type === 'PLANNER_RESPONSE') {
      if (st.model) latestModelRaw = String(st.model)
      const inTok = Number(st.input_tokens) || 0
      const cacheTok = Number(st.cache_read_tokens) || 0
      const outTok = Number(st.output_tokens) || 0
      if (inTok + cacheTok > 0) {
        latestInputRaw = inTok
        latestCacheRead = cacheTok
        latestCtxTokens = inTok + cacheTok
      }
      sumOutputTokens += outTok
      if (Array.isArray(st.tool_calls)) {
        sumMainCalls += st.tool_calls.length
        for (const tc of st.tool_calls) collectToolSkill(tc?.name, tc?.args)
      }
    }
    const isRestartMsg =
      (st?.type === 'SYSTEM_MESSAGE' || st?.type === 'USER_INPUT') &&
      (st?.type === 'SYSTEM_MESSAGE' || c.includes('<SYSTEM_MESSAGE>') || c.includes('<task-notification>')) &&
      isServerRestartNotice(c)
    if (!isRestartMsg && stTs > lastNonRestartStepTs) {
      lastNonRestartStepTs = stTs
    }
    if (st?.type === 'SYSTEM_MESSAGE' || st?.type === 'USER_INPUT') {
      if (st.type === 'SYSTEM_MESSAGE' || c.includes('<SYSTEM_MESSAGE>') || c.includes('<task-notification>')) {
        for (const tid of endedTaskIds(c)) allEndedIds.add(tid)
        if (isRestartMsg) {
          lastRestartNoticeIdx = idx
          if (stTs > lastRestartNoticeTs) lastRestartNoticeTs = stTs
        }
      }
    }
  }
  const cutoffAt = Math.max(effectiveBootAt > 0 ? effectiveBootAt - 1000 : 0, lastRestartNoticeTs)

  const lastUserIdx = parsed.findLastIndex(
    s => s.type === 'USER_INPUT' && !String(s.content || '').includes('<SYSTEM_MESSAGE>'),
  )

  // Check whether the current turn defines a brand-new step list or advances an existing multi-turn plan
  let currentTurnDefinesSteps = false
  let currentTurnAdvancesPlan = false
  if (lastUserIdx >= 0) {
    for (let i = lastUserIdx + 1; i < parsed.length; i++) {
      const st = parsed[i]
      if (st?.type !== 'PLANNER_RESPONSE' || !Array.isArray(st.tool_calls)) continue
      for (const tc of st.tool_calls) {
        const unwrapped = unwrapToolCall(tc?.name || '', unquoteToolArgs(tc?.args))
        if (AGY_OWN_TOOLS.has(unwrapped.tool)) {
          if (Array.isArray(unwrapped.args?.steps) && unwrapped.args.steps.length > 0) {
            currentTurnDefinesSteps = true
          } else if (
            unwrapped.args?.done !== undefined ||
            unwrapped.args?.doing !== undefined ||
            unwrapped.args?.start !== undefined ||
            unwrapped.args?.advance === true
          ) {
            currentTurnAdvancesPlan = true
          }
        } else if (AGY_PLAN_TOOLS.has(unwrapped.tool)) {
          if (
            (Array.isArray(unwrapped.args?.plan) && unwrapped.args.plan.length > 0) ||
            (Array.isArray(unwrapped.args?.steps) && unwrapped.args.steps.length > 0) ||
            (Array.isArray(unwrapped.args?.items) && unwrapped.args.items.length > 0)
          ) {
            currentTurnDefinesSteps = true
          } else if (
            unwrapped.args?.done !== undefined ||
            unwrapped.args?.doing !== undefined ||
            unwrapped.args?.advance === true
          ) {
            currentTurnAdvancesPlan = true
          }
        }
      }
    }
  }

  // Extract any explicit multi-turn plan/pins set by `progress` or `update_plan` in earlier turns of this chat
  let priorPlan = null
  let priorPins = []
  let prevTurnWaitingOnUser = false
  if (lastUserIdx > 0) {
    const prior = createInitialState()
    prior._unpinned = savedUnpinned
    prior._clearedPinsAt = savedClearedPinsAt
    for (let i = 0; i < lastUserIdx; i++) {
      const st = parsed[i]
      if (st?.type !== 'PLANNER_RESPONSE' || !Array.isArray(st.tool_calls)) continue
      const pts = st.created_at ? Date.parse(st.created_at) || 0 : 0
      for (const tc of st.tool_calls) {
        const unwrapped = unwrapToolCall(tc?.name || '', unquoteToolArgs(tc?.args))
        if (AGY_OWN_TOOLS.has(unwrapped.tool)) {
          handleProgressTool(prior, unwrapped.args, pts)
        } else if (AGY_PLAN_TOOLS.has(unwrapped.tool)) {
          applyPlanCall(prior, unwrapped.args)
        }
      }
    }
    for (let i = lastUserIdx - 1; i >= 0; i--) {
      const st = parsed[i]
      if (st?.type === 'USER_INPUT' && !String(st.content || '').includes('<SYSTEM_MESSAGE>')) break
      if (st?.type === 'PLANNER_RESPONSE') {
        const tcs = Array.isArray(st.tool_calls) ? st.tool_calls : []
        if (tcs.some(tc => tc?.name === 'ask_question' || tc?.name === 'AskUserQuestion')) {
          prevTurnWaitingOnUser = true
        } else if (tcs.length === 0 && /\?\s*$/.test(String(st.content || '').trim())) {
          prevTurnWaitingOnUser = true
        }
        break
      }
    }
    if (prior.plan.steps.length > 0 || prior.plan.project) {
      priorPlan = prior.plan
      priorPins = dedupeKeyFiles(prior.keyFiles ?? [], 5)
    }
  }

  if (lastUserIdx >= 0) {
    const uStep = parsed[lastUserIdx]
    const ts = uStep.created_at ? Date.parse(uStep.created_at) || Date.now() : Date.now()
    const uContent = String(uStep.content || '')
    handleTurnStart(state, { text: uContent, turnId: `turn-${lastUserIdx}` }, ts)
    if (priorPlan) {
      const priorHasIncompleteSteps =
        priorPlan.steps.length > 0 && priorPlan.steps.some(s => s.status !== 'completed')
      const cleanUserText = extractUserRequest(uContent).trim()
      const userIsContinuingPlan =
        cleanUserText.length > 0 &&
        cleanUserText.length < 60 &&
        /^(yes|yep|yeah|ok|okay|sure|go|go ahead|continue|keep going|proceed|do it|sounds good|go for|option\s+[a-d1-4])\b/i.test(
          cleanUserText,
        )
      if (
        !currentTurnDefinesSteps &&
        priorHasIncompleteSteps &&
        (currentTurnAdvancesPlan || prevTurnWaitingOnUser || userIsContinuingPlan)
      ) {
        state.plan = {
          ...state.plan,
          project: priorPlan.project || state.plan.project,
          steps: priorPlan.steps.map(s => ({ ...s })),
          note: priorPlan.note || '',
        }
      }
      if (priorPins.length) {
        state.keyFiles = dedupeKeyFiles([...priorPins, ...(state.keyFiles ?? [])], 5)
      }
    }
    if (/^\s*\/boost\b/i.test(extractUserRequest(uContent))) {
      state.ultra = true
    }
    const taskMdEarly = join(convDir, 'task.md')
    if (existsSync(taskMdEarly) && state.plan.steps.length === 0) {
      try {
        const mdSteps = parseTaskMd(readFileSync(taskMdEarly, 'utf-8'))
        if (mdSteps.length) state.plan.steps = mdSteps
      } catch {
        // ignore
      }
    }
    state._syncedUserIdx = lastUserIdx
  }

  let currentCalls = []
  let currentResultIdx = 0
  const sentMessagesAt = new Map()
  const replayStart = lastUserIdx >= 0 ? lastUserIdx + 1 : 0

  for (let i = replayStart; i < parsed.length; i++) {
    const step = parsed[i]
    const ts = step.created_at ? Date.parse(step.created_at) || Date.now() : Date.now()

    if (step.type === 'SYSTEM_MESSAGE' || step.type === 'USER_INPUT') {
      const c = String(step.content || '')
      if (step.type === 'SYSTEM_MESSAGE' || c.includes('<SYSTEM_MESSAGE>') || c.includes('<task-notification>')) {
        clearEndedInState(state, c, ts)
        state.activity = { ...state.activity, lastAt: Math.max(state.activity.lastAt || 0, ts) }
      }
      state.lastSyncedStepIndex = i
      continue
    }

    if (step.type === 'PLANNER_RESPONSE') {
      const tcs = Array.isArray(step.tool_calls) ? step.tool_calls : []
      for (const tc of tcs) {
        if (tc?.name === 'send_message') {
          const recipient = str(unquoteToolArgs(tc?.args)?.Recipient)
          if (recipient && /^[0-9a-f-]{8,}$/i.test(recipient)) {
            sentMessagesAt.set(recipient, Math.max(sentMessagesAt.get(recipient) || 0, ts))
          }
        }
      }
      const batch = describeToolBatch(tcs)
      const contentText = cleanSpokenNote(step.content || '')
      const thinkingText = String(step.thinking || '').trim()
      const cleanThought = extractMeaningfulThought(thinkingText)
      const stepThought = cleanThought || batch.oneSentence
      if (stepThought) {
        state.lastThought = stepThought
        state._lastThoughtAt = ts
      }
      if (contentText) {
        const curStep = state.plan.steps.find(x => x.status === 'in_progress')?.content ?? ''
        const lastLog = (state.log ?? [])[state.log.length - 1]
        const trimmed = short(firstSentence(contentText), 240)
        if (!(lastLog && lastLog.kind === 'note' && lastLog.detail === trimmed)) {
          state.log = [
            ...(state.log ?? []),
            { id: `say:${step.step_index ?? i}`, at: ts, action: 'note', detail: trimmed, state: 'ok', step: curStep, kind: 'note' },
          ].slice(-300)
        }
        state._lastSaidAt = ts
      }
      if (tcs.length > 0) {
        state.activity = {
          ...state.activity,
          isWorking: true,
          batchActiveLabel: batch.activeLabel,
          batchAfterLabel: batch.afterLabel,
          lastAt: Math.max(state.activity.lastAt || 0, ts),
        }
      }
      currentCalls = tcs.map((tc, idx) =>
        handlePreToolUse(
          state,
          { tool: tc?.name || '', toolCall: { name: tc?.name || '', args: unquoteToolArgs(tc?.args) }, stepIdx: `${step.step_index ?? i}_${idx}` },
          ts,
        ),
      )
      if (batch.activeLabel && tcs.length > 0) {
        state.activity = { ...state.activity, lastAction: batch.activeLabel }
      }
      currentResultIdx = 0
      state.lastSyncedStepIndex = i
      continue
    }

    if (step.type === 'GENERIC' && currentResultIdx < currentCalls.length) {
      const pre = currentCalls[currentResultIdx++]
      const outText = String(step.content || '')
      const isRunningStep = step.status === 'RUNNING'
      const isErr = !isRunningStep && (step.status === 'ERROR' || /Command exited with code [1-9]/i.test(outText))
      if (isRunningStep) {
        // Only treat actual background-capable command/workflow steps as detached bgJobs;
        // synchronous read_file/edit_file steps caught mid-flight are foreground actions, never bgJobs.
        const isRealBgStep =
          BG_CAPABLE_TOOLS.has(pre.tool) &&
          (pre.args?.IsDaemon === true ||
            pre.args?.run_in_background === true ||
            /^(?:Created At:[^\n]*\n)?Tool is running as a background task with task id:/im.test(outText) ||
            /^Command running in background with ID:/im.test(outText))
        if (isRealBgStep) {
          const cmdStr = str(pre.args?.command) || str(pre.args?.CommandLine)
          const bgMatch =
            outText.match(/task[ _-]?id:?\s*["'`]?([\w/-]{1,})/i)?.[1]?.split('/').pop() ??
            `step-${step.step_index ?? i}`
          if (!allEndedIds.has(bgMatch)) {
            const logMatch = outText.match(/Task logs are available at:\s*file:\/\/\/?([^\s\r\n]+)/i)?.[1]
            const outputPath = logMatch ? decodeURIComponent(logMatch) : ''
            const label = short(str(pre.args?.description) || str(pre.args?.toolSummary) || cmdStr || friendly(pre.tool), 70)
            state.bgJobs = [
              ...(state.bgJobs ?? []).filter(j => j.id !== bgMatch),
              {
                id: bgMatch,
                label,
                kind: 'job',
                startedAt: ts,
                ...jobTiming(`${label}\n${cmdStr}`, ts),
                ...(outputPath ? { outputPath } : {}),
                ...(targetOf(cmdStr) ? { target: targetOf(cmdStr) } : {}),
              },
            ].slice(-12)
          }
        }
        state.activity = { ...state.activity, lastAt: Math.max(state.activity.lastAt || 0, ts) }
      } else {
        handlePostToolUse(state, pre, { isError: isErr, text: outText, output: outText, error: step.error }, ts)
      }
      state.lastSyncedStepIndex = i
      continue
    }

    state.lastSyncedStepIndex = i
  }

  // Ensure any task IDs that ended anywhere in the transcript are purged from bgJobs
  if (allEndedIds.size > 0) {
    state.bgJobs = (state.bgJobs ?? []).filter(j => !allEndedIds.has(j.id))
  }

  // Apply any in-flight `progress` call whose GENERIC result hasn't landed yet
  const lastStep = parsed[parsed.length - 1]
  const lastTs = lastStep?.created_at ? Date.parse(lastStep.created_at) || Date.now() : Date.now()
  for (let k = currentResultIdx; k < currentCalls.length; k++) {
    const pending = currentCalls[k]
    if (pending?.isOwn) {
      handleProgressTool(state, pending.args, lastTs)
    }
  }

  // If MCP server wrote a fresher direct plan for this exact user turn, keep it
  if (
    savedDirectPlan &&
    savedDirectPlan.userIdx === lastUserIdx &&
    savedDirectPlan.at >= (state.plan.updatedAt || 0)
  ) {
    state.plan = savedDirectPlan.plan
    if (Array.isArray(savedDirectPlan.renders) && savedDirectPlan.renders.length && !state.renders.length) {
      state.renders = savedDirectPlan.renders.map(r => {
        if (r.status === 'running') {
          if (cutoffAt > 0 && (savedDirectPlan.at || r.startedAt || 0) < cutoffAt) {
            return { ...r, status: r.total > 0 && (r.done ?? 0) >= r.total ? 'done' : 'stopped', endedAt: lastTs }
          }
          if (allEndedIds.size > 0 && (state.bgJobs ?? []).length === 0 && !r.logPath) {
            return { ...r, status: 'done', endedAt: lastTs, done: r.total || r.done }
          }
        }
        return { ...r }
      })
    }
  }

  // Merge back manually pinned keyFiles without duplicates (respecting user dismissals)
  state._unpinned = savedUnpinned
  state._clearedPinsAt = savedClearedPinsAt
  state.keyFiles = dedupeKeyFiles(filterDismissedFiles([...(state.keyFiles ?? []), ...savedKeyFiles], state), 5)

  // Restore sticky UI state
  state.expanded = savedExpanded
  state.reviewOpen = savedReviewOpen
  state.reviewHidden = savedReviewHidden
  state.outputsOpen = savedOutputsOpen
  state.focus = savedFocus
  if (savedCardInjected) state._cardInjected = true
  if (savedRemindedIdx !== undefined) state._remindedSilentUserIdx = savedRemindedIdx
  if (savedDirectPlan) state._directPlan = savedDirectPlan
  if (savedStopInfo) state._stopInfo = savedStopInfo

  // Scan Antigravity task logs (<convDir>/.system_generated/tasks/*.log) to keep live renders & timestamps fresh
  let latestTaskMtime = 0
  const tasksDir = join(convDir, '.system_generated', 'tasks')
  if (existsSync(tasksDir)) {
    try {
      for (const fname of readdirSync(tasksDir)) {
        if (!fname.endsWith('.log') && !fname.endsWith('.output')) continue
        const fpath = join(tasksDir, fname)
        const st = statSync(fpath)
        if (st.mtimeMs > latestTaskMtime) latestTaskMtime = st.mtimeMs
        const taskId = fname.replace(/\.(?:log|output)$/i, '')
        const matchedJob = (state.bgJobs ?? []).find(j => j.id === taskId || (!j.outputPath && st.mtimeMs >= j.startedAt - 2000))
        if (matchedJob && !matchedJob.outputPath) {
          matchedJob.outputPath = fpath
        }
      }
    } catch {
      // ignore task dir read error
    }
  }

  let walMtimeMs = 0
  try {
    const walPath = join(appDataDir, 'conversations', `${conversationId}.db-wal`)
    if (existsSync(walPath)) walMtimeMs = statSync(walPath).mtimeMs
  } catch {
    // ignore transient lock
  }

  const freshLiveSignalAt = Math.max(latestTaskMtime || 0, walMtimeMs || 0)
  if (state.activity.isWorking && freshLiveSignalAt > (state.activity.lastAt || 0)) {
    state.activity = { ...state.activity, lastAt: freshLiveSignalAt }
  }

  // Any turn, background job, or render whose last non-restart step/log write predates the current Antigravity boot
  // (or ended with a standalone server-restart notice) cannot possibly still be running after an app restart.
  const uStepTs =
    lastUserIdx >= 0 && parsed[lastUserIdx]?.created_at ? Date.parse(parsed[lastUserIdx].created_at) || 0 : 0
  const latestConvActivityAt = Math.max(lastNonRestartStepTs || 0, latestTaskMtime || 0)
  const predatesCurrentAppBoot =
    effectiveBootAt > 0 && latestConvActivityAt > 0 && latestConvActivityAt < effectiveBootAt - 1000
  const interruptedByRestartNotice =
    lastRestartNoticeIdx > lastUserIdx &&
    lastRestartNoticeIdx === parsed.length - 1 &&
    uStepTs > 0 &&
    lastRestartNoticeTs - uStepTs > 2000

  if (predatesCurrentAppBoot || interruptedByRestartNotice) {
    const stopTs = latestConvActivityAt || lastTs
    state.bgJobs = []
    state.wakeAt = 0
    const stopPreBootRender = r =>
      r.status === 'running'
        ? { ...r, status: r.total > 0 && (r.done ?? 0) >= r.total ? 'done' : 'stopped', endedAt: stopTs }
        : r
    if (Array.isArray(state.renders) && state.renders.length) {
      state.renders = state.renders.map(stopPreBootRender)
    }
    if (Array.isArray(state._directPlan?.renders) && state._directPlan.renders.length) {
      state._directPlan.renders = state._directPlan.renders.map(stopPreBootRender)
    }
    if (Array.isArray(state.agents) && state.agents.length) {
      state.agents = state.agents.map(a =>
        a.status === 'running' ? { ...a, status: 'done', endedAt: stopTs } : a,
      )
    }
    if (Array.isArray(state.claudeRuns) && state.claudeRuns.length) {
      state.claudeRuns = state.claudeRuns.map(r =>
        r.status === 'running' && r.source !== 'session' && r.source !== 'bridge'
          ? { ...r, status: 'done', endedAt: stopTs, updatedAt: stopTs }
          : r,
      )
    }
  }

  // Discover and sync direct + nested subagent trees (.system_generated/subagents/*.json)
  // AND native swarm members BEFORE deciding turn completion, so active background AI workers
  // keep the tracker in Background Work mode instead of falsely jumping to 100% done.
  const syncNow = Date.now()
  const discoveredSubMeta = new Map()
  const scanSubagentsRecursive = (parentCid, depth = 0) => {
    if (!parentCid || depth > 5) return
    const subDir = join(appDataDir, 'brain', parentCid, '.system_generated', 'subagents')
    if (!existsSync(subDir)) return
    let entries = []
    try {
      entries = readdirSync(subDir)
    } catch {
      return
    }
    for (const fname of entries) {
      if (!fname.endsWith('.json')) continue
      const fpath = join(subDir, fname)
      try {
        const fstat = statSync(fpath)
        const desc = JSON.parse(readFileSync(fpath, 'utf-8'))
        const subId = String(desc?.conversationId || fname.replace(/\.json$/i, '')).trim()
        if (!/^[0-9a-f-]{8,}$/i.test(subId) || subId === conversationId || discoveredSubMeta.has(subId)) continue
        const typeName = String(desc?.subagentDescriptor?.typeName || '').trim()
        const label = short(
          String(desc?.subagentDescriptor?.role || typeName || 'Helper'),
          40,
        )
        const stateStr = String(desc?.state || '')
        if (/^teamwork/i.test(typeName)) addSkill('/teamwork', 'command')
        else if (typeName === 'browser') addSkill('/browser', 'command')
        discoveredSubMeta.set(subId, {
          id: subId,
          label,
          typeName,
          state: stateStr,
          mtimeMs: fstat.mtimeMs || 0,
          parentId: parentCid,
          depth: depth + 1,
        })
        scanSubagentsRecursive(subId, depth + 1)
      } catch {
        // ignore unreadable descriptor
      }
    }
  }
  scanSubagentsRecursive(conversationId, 0)

  // Collect all candidate subagent IDs (already tracked in state.agents + discovered in subagent tree)
  const trackedById = new Map()
  for (const ag of state.agents ?? []) {
    if (ag?.id) trackedById.set(ag.id, ag)
  }
  const candidateIds = new Set([...trackedById.keys(), ...discoveredSubMeta.keys()])

  // First pass: inspect every subagent's transcript & collect any cross-subagent send_message timestamps
  const subAnalysis = new Map()
  for (const cid of candidateIds) {
    if (!/^[0-9a-f-]{8,}$/i.test(cid)) continue
    const meta = discoveredSubMeta.get(cid)
    const existing = trackedById.get(cid)
    const subConvDir = join(appDataDir, 'brain', cid)
    const subTr = join(subConvDir, '.system_generated', 'logs', 'transcript.jsonl')
    const subTasksDir = join(subConvDir, '.system_generated', 'tasks')

    let subTaskMtime = 0
    if (existsSync(subTasksDir)) {
      try {
        for (const tf of readdirSync(subTasksDir)) {
          if (!tf.endsWith('.log') && !tf.endsWith('.output')) continue
          const st = statSync(join(subTasksDir, tf))
          if (st.mtimeMs > subTaskMtime) subTaskMtime = st.mtimeMs
        }
      } catch {
        // ignore
      }
    }

    let calls = 0
    let firstTs = 0
    let lastStepTs = 0
    let lastAt = existing?.lastAt || meta?.mtimeMs || 0
    let lastAct = existing?.lastAction || 'starting'
    let lastDet = existing?.lastDetail || ''
    let lastStep = null
    let lineCount = 0
    let hasRunningStep = false
    const subActions = []

    if (existsSync(subTr)) {
      try {
        const subLines = readFileSync(subTr, 'utf-8').split('\n').filter(l => l.trim())
        for (const sl of subLines) {
          let st
          try {
            st = JSON.parse(sl)
          } catch {
            continue
          }
          if (!st || typeof st !== 'object') continue
          lineCount++
          const sts = st.created_at ? Date.parse(st.created_at) || lastAt : lastAt
          if (sts && (!firstTs || sts < firstTs)) firstTs = sts
          if (sts > lastStepTs) lastStepTs = sts
          if (sts > lastAt) lastAt = sts
          lastStep = st
          if (st.type === 'PLANNER_RESPONSE') {
            const tcs = Array.isArray(st.tool_calls) ? st.tool_calls : []
            if (tcs.length > 0) {
              calls += tcs.length
              for (const tc of tcs) {
                collectToolSkill(tc?.name, tc?.args)
                if (tc?.name === 'send_message') {
                  const rec = str(unquoteToolArgs(tc?.args)?.Recipient)
                  if (rec && /^[0-9a-f-]{8,}$/i.test(rec)) {
                    sentMessagesAt.set(rec, Math.max(sentMessagesAt.get(rec) || 0, sts))
                  }
                }
                const tcArgs = unquoteToolArgs(tc?.args)
                const unwrappedTc = unwrapToolCall(tc?.name || '', tcArgs)
                const k = kindOf(unwrappedTc.tool, unwrappedTc.args)
                if (k !== 'internal') {
                  subActions.push({
                    id: `sub:${cid}:${st.step_index ?? lineCount}:${subActions.length}`,
                    at: sts,
                    action: friendlyToolAction(unwrappedTc.tool, unwrappedTc.args),
                    detail: detailOf(unwrappedTc.tool, unwrappedTc.args),
                    state: 'ok',
                    step: '',
                    kind: k,
                    agent: cid,
                  })
                }
              }
              const lastTc = tcs[tcs.length - 1]
              const uArgs = unquoteToolArgs(lastTc?.args)
              const unwrapped = unwrapToolCall(lastTc?.name || '', uArgs)
              lastAct = friendlyToolAction(unwrapped.tool, unwrapped.args)
              lastDet = detailOf(unwrapped.tool, unwrapped.args)
            }
          } else if (st.type === 'GENERIC' && st.status === 'RUNNING') {
            hasRunningStep = true
          } else if (st.type === 'SYSTEM_MESSAGE' || st.type === 'USER_INPUT') {
            lastAct = 'thinking'
            lastDet = ''
          }
        }
      } catch {
        // ignore read error
      }
    }

    if (subTaskMtime > lastAt) lastAt = subTaskMtime
    subAnalysis.set(cid, {
      cid,
      meta,
      existing,
      calls,
      firstTs,
      lastStepTs,
      lastAt,
      lastAct,
      lastDet,
      lastStep,
      lineCount,
      hasRunningStep,
      subTaskMtime,
      subActions: subActions.slice(-6),
    })
  }

  // Second pass: resolve running vs done status for every subagent (using complete sentMessagesAt)
  for (const [cid, info] of subAnalysis.entries()) {
    const { meta, existing, calls, firstTs, lastStepTs, lastAt, lastAct, lastDet, lastStep, lineCount, hasRunningStep, subTaskMtime, subActions } = info
    const isDeadState = Boolean(meta?.state && !/ALIVE|RUNNING|ACTIVE/i.test(meta.state))
    const isFailedState = Boolean(meta?.state && /FAIL|ERROR/i.test(meta.state))
    const sentMsgTs = sentMessagesAt.get(cid) || 0
    const endedByFinalReply = Boolean(
      lastStep &&
        lastStep.type === 'PLANNER_RESPONSE' &&
        (!Array.isArray(lastStep.tool_calls) || lastStep.tool_calls.length === 0),
    )

    let isRunning = false
    if (!predatesCurrentAppBoot && !interruptedByRestartNotice && !isDeadState) {
      if (lineCount === 0) {
        const refTs = Math.max(existing?.startedAt || 0, meta?.mtimeMs || 0, sentMsgTs)
        isRunning = refTs > 0 && syncNow - refTs < 60 * 1000 && !(cutoffAt > 0 && refTs < cutoffAt)
      } else if (!endedByFinalReply || hasRunningStep) {
        const refTs = Math.max(lastStepTs || lastAt, subTaskMtime, sentMsgTs)
        isRunning = !(cutoffAt > 0 && refTs < cutoffAt) && syncNow - refTs < 15 * 60 * 1000
      } else if (sentMsgTs > lastStepTs && syncNow - sentMsgTs < 60 * 1000) {
        // Parent or sibling just sent a message to wake this subagent up
        isRunning = true
      }
    }

    const wokenByMsg = isRunning && sentMsgTs > lastStepTs
    const includeDiscovered = Boolean(meta && (isRunning || (uStepTs > 0 && (lastStepTs || lastAt) >= uStepTs - 2000) || (firstTs > 0 && firstTs >= (parsed[0]?.created_at ? Date.parse(parsed[0].created_at) - 2000 : 0))))
    if (existing) {
      existing.calls = Math.max(existing.calls || 0, calls)
      if (firstTs && (!existing.startedAt || firstTs < existing.startedAt)) existing.startedAt = firstTs
      if (meta?.typeName && !existing.typeName) existing.typeName = meta.typeName
      if (meta?.depth) existing.depth = meta.depth
      if (meta?.parentId) existing.parentId = meta.parentId
      existing.lastAction = wokenByMsg ? 'thinking' : lastAct
      existing.lastDetail = wokenByMsg ? '' : lastDet
      existing.lastAt = Math.max(existing.lastAt || 0, lastAt, sentMsgTs)
      if (isRunning) {
        existing.status = 'running'
        existing.endedAt = 0
      } else if (existing.status === 'running') {
        existing.status = isFailedState ? 'failed' : 'done'
        existing.endedAt = lastStepTs || lastAt || lastTs
      }
      if (subActions?.length) {
        state.log = [...(state.log ?? []).filter(x => x.agent !== cid), ...subActions].slice(-300)
      }
    } else if (includeDiscovered) {
      state.agents = [
        ...(state.agents ?? []),
        {
          id: cid,
          label: meta.label,
          typeName: meta.typeName || '',
          depth: meta.depth || 1,
          parentId: meta.parentId || '',
          startedAt: firstTs || meta.mtimeMs || syncNow,
          endedAt: isRunning ? 0 : lastStepTs || lastAt || lastTs,
          status: isRunning ? 'running' : isFailedState ? 'failed' : 'done',
          lastAction: wokenByMsg ? 'thinking' : lastAct || 'starting',
          lastDetail: wokenByMsg ? '' : lastDet,
          lastAt: Math.max(lastAt, sentMsgTs, meta.mtimeMs || 0) || syncNow,
          calls: Math.max(calls, isRunning ? 1 : 0),
          hiccups: 0,
        },
      ].slice(-20)
      if (subActions?.length) {
        state.log = [...(state.log ?? []).filter(x => x.agent !== cid), ...subActions].slice(-300)
      }
    }
  }

  // Sync Native Swarm members if this conversation coordinates a swarm
  const swarmRosterPath = join(convDir, '.system_generated', 'swarm', 'members.json')
  if (existsSync(swarmRosterPath)) {
    addSkill('/swarm', 'command')
    try {
      const rosterMtime = statSync(swarmRosterPath).mtimeMs
      const roster = JSON.parse(readFileSync(swarmRosterPath, 'utf-8'))
      const members = roster?.members ?? {}
      for (const [name, m] of Object.entries(members)) {
        if (name === 'coordinator' || m?.role === 'coordinator' || m?.killed) continue
        const cid = m?.conversation_id || `swarm-${name}`
        const isRunning =
          m?.wake_mode === 'working' &&
          !predatesCurrentAppBoot &&
          !interruptedByRestartNotice &&
          !(cutoffAt > 0 && rosterMtime < cutoffAt)
        const existing = (state.agents ?? []).find(x => x.id === cid)
        if (!existing) {
          state.agents = [
            ...(state.agents ?? []),
            {
              id: cid,
              label: short(name, 40),
              typeName: 'swarm',
              depth: 1,
              startedAt: syncNow,
              endedAt: isRunning ? 0 : syncNow,
              status: isRunning ? 'running' : 'done',
              lastAction: isRunning ? 'working in swarm' : 'waiting',
              lastDetail: m?.role || '',
              lastAt: syncNow,
              calls: 1,
              hiccups: 0,
            },
          ].slice(-20)
        } else {
          existing.status = isRunning ? 'running' : 'done'
          if (isRunning) existing.lastAt = Math.max(existing.lastAt || 0, rosterMtime)
        }
      }
    } catch {
      // ignore
    }
  }

  // Finalize collected Antigravity commands & loaded skills (commands first, then skills)
  state.skills = [...skillsMap.values()]
    .sort((a, b) => (a.kind === 'command' ? -1 : 1) - (b.kind === 'command' ? -1 : 1))
    .slice(0, 12)

  const totalSubCalls = (state.agents ?? []).reduce((n, ag) => n + (Number(ag.calls) || 0), 0)
  const cacheHitPct = latestCtxTokens > 0 ? Math.round((latestCacheRead / latestCtxTokens) * 100) : 0
  state.telemetry = {
    model: prettyModelName(latestModelRaw),
    rawModel: latestModelRaw,
    contextTokens: latestCtxTokens,
    totalOutputTokens: sumOutputTokens,
    cacheHitPct,
    totalCalls: sumMainCalls + totalSubCalls,
  }

  // Determine if the latest turn has ended, was stopped, predates an app restart, or was abandoned long ago
  if (
    lastStep?.type === 'PLANNER_RESPONSE' &&
    (!Array.isArray(lastStep.tool_calls) || lastStep.tool_calls.length === 0) &&
    state.activity.isWorking
  ) {
    handleTurnComplete(
      state,
      {
        turnId: state.activity.turnId || `turn-${state._syncedUserIdx ?? 0}`,
        reason: lastStep.status === 'ERROR' ? 'error' : 'answer',
        answer: String(lastStep.content || ''),
        durationMs: state.activity.turnAt ? lastTs - state.activity.turnAt : 1000,
      },
      lastTs,
    )
  } else if (savedStopInfo && savedStopInfo.stepCount === parsed.length && state.activity.isWorking) {
    handleTurnComplete(
      state,
      {
        turnId: state.activity.turnId || `turn-${state._syncedUserIdx ?? 0}`,
        reason: savedStopInfo.reason || 'answer',
        durationMs: state.activity.turnAt ? (savedStopInfo.at || lastTs) - state.activity.turnAt : 1000,
      },
      savedStopInfo.at || lastTs,
    )
  } else if ((predatesCurrentAppBoot || interruptedByRestartNotice) && state.activity.isWorking) {
    const stopTs = latestConvActivityAt || lastTs
    handleTurnComplete(
      state,
      {
        turnId: state.activity.turnId || `turn-${state._syncedUserIdx ?? 0}`,
        reason: 'aborted',
        isAborted: true,
        durationMs: state.activity.turnAt ? Math.max(1000, stopTs - state.activity.turnAt) : 1000,
      },
      stopTs,
    )
  } else if (
    state.activity.isWorking &&
    state.activity.lastAction !== 'waiting for your answer' &&
    Date.now() - Math.max(state.activity.lastAt || 0, latestTaskMtime) > 15 * 60 * 1000
  ) {
    // Turn was canceled or closed >15m ago without a final PLANNER_RESPONSE: pause cleanly instead of red zombie
    const endTs = Math.max(state.activity.lastAt || lastTs, latestTaskMtime || lastTs)
    handleTurnComplete(
      state,
      {
        turnId: state.activity.turnId || `turn-${state._syncedUserIdx ?? 0}`,
        reason: 'aborted',
        isAborted: true,
        durationMs: state.activity.turnAt ? Math.max(1000, endTs - state.activity.turnAt) : 1000,
      },
      endTs,
    )
  }

  // If PreInvocation fired for a brand-new turn that is currently streaming Thinking > before transcript.jsonl
  // flushes its new step, immediately transition out of idle/review into live working mode.
  const hookPending =
    savedHookInvocation &&
    savedHookInvocation.at > 0 &&
    (!effectiveBootAt || savedHookInvocation.at >= effectiveBootAt - 1000) &&
    Date.now() - Math.max(savedHookInvocation.at, walMtimeMs || 0) < 10 * 60 * 1000 &&
    parsed.length <= (savedHookInvocation.stepCount ?? 0) &&
    !(savedStopInfo && (savedStopInfo.at ?? 0) >= savedHookInvocation.at)

  if (hookPending) {
    state._hookInvocation = savedHookInvocation
    state.reviewHidden = false
    const promptText = extractUserRequest(String(savedHookInvocation.userInput || '')).trim()
    const allStepsDone =
      Array.isArray(state.plan?.steps) &&
      state.plan.steps.length > 0 &&
      state.plan.steps.every(s => s.status === 'completed')
    if (promptText && allStepsDone) {
      state.plan = { project: '', steps: [], note: '', updatedAt: savedHookInvocation.at }
    }
    if (!state.activity.isWorking) {
      handleTurnStart(
        state,
        {
          text: promptText || state.plan?.project || 'Thinking…',
          turnId: `hook-${savedHookInvocation.at}`,
        },
        savedHookInvocation.at,
      )
    }
    state.activity = {
      ...state.activity,
      isWorking: true,
      lastAction: state.activity.calls ? state.activity.lastAction || 'thinking' : 'thinking',
      lastAt: Math.max(state.activity.lastAt || 0, savedHookInvocation.at, walMtimeMs || 0),
    }
  } else {
    state._hookInvocation = null
  }

  // Sync task.md checklist if present and plan.steps is empty
  const taskMdPath = join(convDir, 'task.md')
  if (existsSync(taskMdPath) && state.plan.steps.length === 0) {
    try {
      const mdSteps = parseTaskMd(readFileSync(taskMdPath, 'utf-8'))
      if (mdSteps.length) {
        state.plan.steps = mdSteps.map(s => ({ ...s, text: s.content }))
      }
    } catch {
      // ignore
    }
  }

  pollLiveState(state, Date.now())
  return state
}

// ---------------------------------------------------------------------------
// Persistent State Storage (shared between MCP Server, Hooks, and Sidecar)
// ---------------------------------------------------------------------------

export function getPluginDataDir(appDataDir) {
  if (!appDataDir && process.env.PLUGIN_DATA) return process.env.PLUGIN_DATA
  const appData = appDataDir || process.env.ANTIGRAVITY_APP_DATA_DIR || join(homedir(), '.gemini', 'antigravity')
  return join(appData, 'plugin_data', 'progress-tracker')
}

export function getSidecarUrl() {
  try {
    const f = join(getPluginDataDir(), 'sidecar-url.txt')
    if (existsSync(f)) return readFileSync(f, 'utf-8').trim()
  } catch {
    // ignore
  }
  return ''
}

export function saveSidecarUrl(url) {
  if (!url) return
  try {
    const dir = getPluginDataDir()
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'sidecar-url.txt'), String(url).trim(), 'utf-8')
  } catch {
    // ignore
  }
}

export function recordUiFocus(convId, source = 'ui', at = Date.now()) {
  if (!convId || !/^[0-9a-f-]{8,}$/i.test(convId)) return
  try {
    const dir = getPluginDataDir()
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'ui-focus.json'), JSON.stringify({ id: convId, source, at }), 'utf-8')
  } catch {
    // ignore
  }
}

export function readUiFocus() {
  try {
    const f = join(getPluginDataDir(), 'ui-focus.json')
    if (!existsSync(f)) return null
    const parsed = JSON.parse(readFileSync(f, 'utf-8'))
    if (parsed?.id && /^[0-9a-f-]{8,}$/i.test(parsed.id)) {
      return { id: parsed.id, source: parsed.source || 'ui', at: Number(parsed.at) || 0 }
    }
  } catch {
    // ignore
  }
  return null
}

export function getServerBootAt(appDataDir) {
  try {
    const f = join(getPluginDataDir(appDataDir), 'server-session.json')
    if (existsSync(f)) {
      const parsed = JSON.parse(readFileSync(f, 'utf-8'))
      const bootAt = Number(parsed?.bootAt) || 0
      if (bootAt > 0) return bootAt
    }
  } catch {
    // ignore
  }
  return 0
}

function isPidAlive(pid) {
  const n = Number(pid) || 0
  if (n <= 0) return false
  try {
    process.kill(n, 0)
    return true
  } catch (err) {
    return err?.code === 'EPERM'
  }
}

export function ensureServerSession(ppid = process.ppid, now = Date.now(), role = 'sidecar') {
  const dir = getPluginDataDir()
  const f = join(dir, 'server-session.json')
  const curPpid = Number(ppid) || 0
  try {
    if (existsSync(f)) {
      const stored = JSON.parse(readFileSync(f, 'utf-8'))
      const prevBootAt = Number(stored?.bootAt) || 0
      const sidecarPpid = Number(stored?.sidecarPpid ?? stored?.ppid) || 0
      const mcpPpid = Number(stored?.mcpPpid) || 0

      if (prevBootAt > 0) {
        if (role === 'sidecar') {
          if (curPpid > 0 && sidecarPpid === curPpid && isPidAlive(curPpid)) {
            return prevBootAt
          }
          if ((mcpPpid > 0 && isPidAlive(mcpPpid)) || (!sidecarPpid && Math.abs(now - prevBootAt) < 120_000)) {
            mkdirSync(dir, { recursive: true })
            writeFileSync(f, JSON.stringify({ sidecarPpid: curPpid, mcpPpid, bootAt: prevBootAt }), 'utf-8')
            return prevBootAt
          }
        } else if (role === 'mcp') {
          if (
            (sidecarPpid > 0 && isPidAlive(sidecarPpid)) ||
            (mcpPpid > 0 && mcpPpid === curPpid && isPidAlive(curPpid)) ||
            (sidecarPpid === 0 && mcpPpid === 0)
          ) {
            if (curPpid > 0 && mcpPpid !== curPpid) {
              mkdirSync(dir, { recursive: true })
              writeFileSync(f, JSON.stringify({ sidecarPpid, mcpPpid: curPpid, bootAt: prevBootAt }), 'utf-8')
            }
            return prevBootAt
          }
        } else {
          // role === 'hook' (ephemeral shell ppid): never overwrite unless a recorded host PID actually died
          if (
            (sidecarPpid > 0 && isPidAlive(sidecarPpid)) ||
            (mcpPpid > 0 && isPidAlive(mcpPpid)) ||
            (sidecarPpid === 0 && mcpPpid === 0)
          ) {
            return prevBootAt
          }
        }
      }

      // Antigravity restarted (previous host PID changed or exited) — record the fresh boot timestamp
      const next = {
        sidecarPpid: role === 'sidecar' ? curPpid : 0,
        mcpPpid: role === 'mcp' ? curPpid : 0,
        bootAt: now,
      }
      mkdirSync(dir, { recursive: true })
      writeFileSync(f, JSON.stringify(next), 'utf-8')
      return now
    }
    // First initialization: seed from sidecar.log's latest startup timestamp if available
    let bootAt = now
    const sidecarLog = join(getAppDataDir(), 'sidecar_data', 'progress-tracker', 'progress_card', 'logs', 'sidecar.log')
    if (existsSync(sidecarLog)) {
      const tail = readFileSync(sidecarLog, 'utf-8').slice(-8000)
      const matches = [...tail.matchAll(/started at (\d{4}-\d{2}-\d{2}T[^\s=]+)/g)]
      const lastIso = matches[matches.length - 1]?.[1]
      const parsedTs = lastIso ? Date.parse(lastIso) : 0
      if (parsedTs > 0 && parsedTs <= now && now - parsedTs < 24 * 3600 * 1000) {
        bootAt = parsedTs
      }
    }
    const next = {
      sidecarPpid: role === 'sidecar' ? curPpid : 0,
      mcpPpid: role === 'mcp' ? curPpid : 0,
      bootAt,
    }
    mkdirSync(dir, { recursive: true })
    writeFileSync(f, JSON.stringify(next), 'utf-8')
    return bootAt
  } catch {
    return now
  }
}

const userConvCache = new Map()
export function isUserConversation(appDataDir, convId) {
  if (!appDataDir || !convId || !/^[0-9a-f-]{8,}$/i.test(convId)) return false
  const cacheKey = `${appDataDir}::${convId}`
  if (userConvCache.get(cacheKey) === true) return true
  const tr = join(appDataDir, 'brain', convId, '.system_generated', 'logs', 'transcript.jsonl')
  if (!existsSync(tr)) return false
  try {
    const head = readFileSync(tr, 'utf-8').slice(0, 16000)
    const isUser = head.includes('"USER_EXPLICIT"') || (head.includes('"USER_INPUT"') && head.includes('<USER_REQUEST>'))
    if (isUser) userConvCache.set(cacheKey, true)
    return isUser
  } catch {
    return false
  }
}

export function getAppDataDir() {
  if (process.env.ANTIGRAVITY_APP_DATA_DIR) return process.env.ANTIGRAVITY_APP_DATA_DIR
  const dataDir = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR
  if (dataDir) {
    for (let d = dataDir; d !== dirname(d); d = dirname(d)) {
      if (basename(d) === 'sidecar_data') return dirname(d)
    }
  }
  return join(homedir(), '.gemini', 'antigravity')
}

// Strictly match an MCP tool call without conversationId ONLY to the conversation whose latest PLANNER_RESPONSE
// actually contains an active/pending call to `progress` or `update_plan` — NEVER guess by mtime alone.
export function matchPendingMcpConversationId(matchHint = null) {
  const appData = getAppDataDir()
  const brainDir = join(appData, 'brain')
  if (!existsSync(brainDir)) return ''
  try {
    const recentCutoff = Date.now() - 2 * 60 * 1000
    const needle = String(matchHint?.title || matchHint?.note || matchHint?.explanation || '').trim()
    const candidates = []
    for (const name of readdirSync(brainDir)) {
      if (!/^[0-9a-f-]{8,}$/i.test(name)) continue
      const tr = join(brainDir, name, '.system_generated', 'logs', 'transcript.jsonl')
      if (!existsSync(tr)) continue
      const st = statSync(tr)
      if (st.mtimeMs >= recentCutoff) candidates.push({ id: name, tr, mtimeMs: st.mtimeMs })
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)
    const pendingMatches = []
    for (const c of candidates) {
      try {
        const tail = readFileSync(c.tr, 'utf-8').slice(-32000).trim()
        const lines = tail.split('\n').filter(Boolean)
        const lastStep = JSON.parse(lines[lines.length - 1] || '{}')
        // In-flight MCP tool call means the latest step in transcript is PLANNER_RESPONSE (or GENERIC siblings) from that exact call
        const recentSteps = lines.slice(-5).map(l => {
          try { return JSON.parse(l) } catch { return null }
        }).filter(Boolean)
        const lastPlanner = [...recentSteps].reverse().find(s => s.type === 'PLANNER_RESPONSE')
        if (!lastPlanner || !Array.isArray(lastPlanner.tool_calls)) continue
        const rawPlanner = JSON.stringify(lastPlanner.tool_calls)
        if (!rawPlanner.includes('progress') && !rawPlanner.includes('update_plan')) continue
        if (needle && rawPlanner.includes(needle)) return c.id
        if (lastStep.type === 'PLANNER_RESPONSE' || lastStep.type === 'GENERIC') {
          pendingMatches.push(c.id)
        }
      } catch {
        // ignore
      }
    }
    return pendingMatches.length === 1 ? pendingMatches[0] : ''
  } catch {
    return ''
  }
}

export function resolveActiveConversationId(explicitConvId, matchHint = null) {
  if (explicitConvId && /^[0-9a-f-]{8,}$/i.test(explicitConvId)) return explicitConvId
  if (matchHint) {
    const strictMatch = matchPendingMcpConversationId(matchHint)
    if (strictMatch) return strictMatch
  }
  const appData = getAppDataDir()
  const brainDir = join(appData, 'brain')
  if (!existsSync(brainDir)) return 'default'
  try {
    const candidates = []
    for (const name of readdirSync(brainDir)) {
      if (!/^[0-9a-f-]{8,}$/i.test(name)) continue
      if (!isUserConversation(appData, name)) continue
      const tr = join(brainDir, name, '.system_generated', 'logs', 'transcript.jsonl')
      if (!existsSync(tr)) continue
      const st = statSync(tr)
      candidates.push({ id: name, tr, mtimeMs: st.mtimeMs, size: st.size })
    }
    if (!candidates.length) return 'default'
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)
    return candidates[0].id
  } catch {
    return 'default'
  }
}

export function loadConvState(convId, matchHint = null) {
  const dir = getPluginDataDir()
  const id = resolveActiveConversationId(convId, matchHint)
  const file = join(dir, `state-${id}.json`)
  const histFile = join(dir, 'history.json')
  const state = createInitialState()
  if (existsSync(file)) {
    try {
      const loaded = JSON.parse(readFileSync(file, 'utf-8'))
      if (loaded && typeof loaded === 'object') {
        for (const k of Object.keys(loaded)) {
          if (/^\d+$/.test(k)) delete loaded[k]
        }
        Object.assign(state, loaded)
      }
    } catch {
      // use fresh state
    }
  }
  if (existsSync(histFile)) {
    try {
      const h = JSON.parse(readFileSync(histFile, 'utf-8'))
      if (Array.isArray(h.jobHistory)) state.jobHistory = h.jobHistory
      if (Array.isArray(h.helperHistory)) state.helperHistory = h.helperHistory
      if (h.lang) state.lang = h.lang
    } catch {
      // ignore
    }
  }
  setLang(state.lang === 'fr' || state.lang === 'ja' ? state.lang : 'en')
  return { state, id, dir, file, histFile }
}

export function saveConvState(state, convId) {
  const dir = getPluginDataDir()
  const id = resolveActiveConversationId(convId)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `state-${id}.json`)
  const histFile = join(dir, 'history.json')
  for (const k of Object.keys(state)) {
    if (/^\d+$/.test(k)) delete state[k]
  }
  writeFileSync(file, JSON.stringify(state, null, 2), 'utf-8')
  writeFileSync(
    histFile,
    JSON.stringify(
      {
        jobHistory: state.jobHistory ?? [],
        helperHistory: state.helperHistory ?? [],
        lang: state.lang ?? 'en',
      },
      null,
      2,
    ),
    'utf-8',
  )
}
