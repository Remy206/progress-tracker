export type Step = { content: string; status: 'pending' | 'in_progress' | 'completed' }
export type Plan = { project: string; steps: Step[]; note: string; updatedAt: number }
export type Activity = {
  isWorking: boolean
  lastAction: string
  lastAt: number
  turnAt: number
  calls: number
  turnId?: string
  stepKey?: string
  stepCalls?: number
  stepStartedAt?: number
  stepDurations?: number[]
  failStreak?: number
  hiccups?: number
}
export type LogEntry = {
  id: string
  at: number
  action: string
  detail: string
  state: 'running' | 'ok' | 'error'
  step: string
  kind: string
  agent?: string
}
// big: a real problem (run ended on it, 3 failures in a row, API error), not a hiccup.
export type Issue = { at: number; tool: string; title: string; text: string; big?: boolean }
export type Render = {
  id: string
  label: string
  startedAt: number
  endedAt: number
  status: 'running' | 'done' | 'failed'
  done: number
  total: number
  logPath?: string
  linkedBgId?: string
}
// A row placed in the conversation: the live card, a finished step, or a run's summary.
export type Row = {
  id: string
  turnId: string
  state: 'live' | 'step' | 'final'
  title: string
  startedAt: number
  took: number
  outcome: '' | 'done' | 'paused' | 'problem'
  done: number
  total: number
  hiccups: number
  summary?: string
  // Claude's whole final message, for the Copy button.
  answer?: string
  finishedAt?: number
}
// One helper agent (subagent) of the current request.
export type AgentRow = {
  id: string
  label: string
  startedAt: number
  endedAt: number
  status: 'running' | 'done' | 'failed'
  lastAction: string
  lastDetail: string
  lastAt: number
  calls: number
  hiccups: number
  planDone?: number
  planTotal?: number
}
// A file this task made or changed: a render, an image, a document.
export type Output = {
  path: string
  kind: 'video' | 'image' | 'audio' | 'doc' | 'file'
  desc: string
  at: number
  how: 'made' | 'edited'
}
// Work still going on after Claude's reply ended: a background command, a watcher.
export type BgJob = {
  id: string
  label: string
  kind: string
  startedAt: number
  // Read live from the job's output file (or a log the progress tool named).
  outputPath?: string
  done?: number
  total?: number
  lastLine?: string
  lastOutputAt?: number
  // Antigravity (gemini-bg.mjs): actions so far, when the count last moved, the step title, the newest actions.
  agyActions?: number
  agyActionsAt?: number
  agyStep?: string
  agyNow?: string
  agyRecent?: string[]
  // A workflow's phase titles, from its script's meta.
  phases?: string[]
  // When the job will end, if known (a sleep/timeout length, or a clock time like "at 21:19").
  endsAt?: number
  // A server/receiver: runs until stopped and waits for input, so silence is normal and it has no %.
  server?: boolean
  // The file the job writes (an -o / --out / last media path), watched for growth.
  target?: string
  targetSize?: number
  targetGrewAt?: number
}
// An important file pinned on the card (or a folder).
export type KeyFile = { path: string; label: string; isDir: boolean; at: number }
// An active or recently finished Antigravity (Gemini CLI / bridge) delegation invoked by Claude.
export type AgyRun = {
  id: string
  tool: string
  model: string
  mode: string
  label: string
  action: string
  startedAt: number
  endedAt: number
  updatedAt?: number
  status: 'running' | 'done' | 'failed'
  pct?: number
  subagentsWorking?: number
  subagentsTotal?: number
  skills?: string[]
  contextTokens?: number
  agentId?: string
  convId?: string
  monitorPath?: string
  outputPath?: string
  externalSource?: 'bridge' | 'ide'
}
export type AgyPast = { key: string; ms: number }
export type Tab = 'overview' | 'details' | 'pictures' | 'rendering'
export type ActionFilter = 'all' | 'code' | 'terminal' | 'search' | 'agents' | 'mcp'

declare module 'claude-code' {
  interface PluginState {
    'progress-tracker': {
      plan: Shaped<Plan>
      activity: Shaped<Activity>
      tick: number
      log: Shaped<LogEntry[]>
      issue: Shaped<Issue | null>
      pictures: Shaped<string[]>
      renders: Shaped<Render[]>
      rows: Shaped<Row[]>
      agents: Shaped<AgentRow[]>
      skills: Shaped<string[]>
      focus: string
      agyOpen: string
      reviewOpen: boolean
      reviewHidden: boolean
      tab: Tab
      expanded: boolean
      actionFilter: ActionFilter
      outputs: Shaped<Output[]>
      outputsOpen: boolean
      outputsAll: boolean
      keyFiles: Shaped<KeyFile[]>
      unpinned: Shaped<Record<string, number>>
      clearedPinsAt: number
      bgJobs: Shaped<BgJob[]>
      agyRuns: Shaped<AgyRun[]>
      agyHistory: Shaped<AgyPast[]>
      agyExpanded: boolean
      helperHistory: Shaped<{ calls: number; ms: number }[]>
      jobHistory: Shaped<{ key: string; ms: number }[]>
      wakeAt: number
      lang: string
      ultra: boolean
      modelTier: string
    }
  }
}
