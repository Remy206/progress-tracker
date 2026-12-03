#!/usr/bin/env node
// Progress Tracker Lifecycle Hook Handler for Google Antigravity
// Handles SessionStart, PreInvocation, PostInvocation, PostToolUse, and Stop.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  loadConvState,
  saveConvState,
  handleTurnStart,
  handlePreToolUse,
  handlePostToolUse,
  handleTurnComplete,
  syncFromAntigravity,
  hasTranscriptCardEmbed,
  lastModelMessageHasEmbed,
  lastModelStepWasSilentToolBatch,
  ensureServerSession,
  buildViewModel,
  publishAntigravityIdeLive,
  getAppDataDir,
  getSidecarUrl,
} from '../core/tracker.mjs'
import { renderCardHtml } from '../core/card_html.mjs'

const eventName = process.argv[2] || 'PostToolUse'

let payload = {}
try {
  const raw = readFileSync(0, 'utf-8').trim()
  if (raw) payload = JSON.parse(raw)
} catch {
  // empty or non-JSON stdin
}

function extractConvIdFromPayload(p) {
  if (p?.conversationId && /^[0-9a-f-]{8,}$/i.test(p.conversationId)) return p.conversationId
  if (process.env.ANTIGRAVITY_CONVERSATION_ID && /^[0-9a-f-]{8,}$/i.test(process.env.ANTIGRAVITY_CONVERSATION_ID)) {
    return process.env.ANTIGRAVITY_CONVERSATION_ID
  }
  for (const rawPath of [p?.artifactDirectoryPath, p?.transcriptPath]) {
    const m = String(rawPath || '').match(/brain[\\/]([0-9a-f-]{8,})/i)
    if (m?.[1]) return m[1]
  }
  return ''
}

const convId = extractConvIdFromPayload(payload)
const appDataDir = getAppDataDir()
const now = Date.now()
ensureServerSession(process.ppid, now, 'hook')
let outputObj = eventName === 'Stop' ? { decision: 'allow' } : {}

if (!convId) {
  process.stdout.write(JSON.stringify(outputObj) + '\n')
  process.exit(0)
}

function writeCardIfChanged(artDir, vm, id) {
  if (!artDir) return
  try {
    mkdirSync(artDir, { recursive: true })
    const cardPath = join(artDir, 'progress-card.html')
    const html = renderCardHtml(vm, { sidecarUrl: getSidecarUrl(), conversationId: id })
    if (existsSync(cardPath)) {
      const prev = readFileSync(cardPath, 'utf-8')
      if (prev === html) return
    }
    writeFileSync(cardPath, html, 'utf-8')
  } catch {
    // ignore write error
  }
}

// Deterministically inject the inline Progress Tracker card AT MOST ONCE per conversation,
// OR inject an invisible model-only guardrail if an older conversation is few-shot parroting <agent-embed>.
function buildCardOrAntiParrotInjection(state, id, artDir) {
  if (!artDir || !id || id === 'default') return null
  const alreadyEmbedded = Boolean(state._cardInjected) || hasTranscriptCardEmbed(appDataDir, id)
  if (!alreadyEmbedded) {
    state._cardInjected = true
    const vmPre = buildViewModel(state, now)
    writeCardIfChanged(artDir, vmPre, id)
    const cardUrl = `file:///${join(artDir, 'progress-card.html').replace(/\\/g, '/').replace(/^\/+/, '')}`
    return {
      injectSteps: [
        {
          systemMessage: {
            systemMessage:
              'The live Progress Tracker card is now mounted inline at the top of this chat. Do NOT output <agent-embed> or [Progress Tracker](sidecar://...) in your replies — call the progress MCP tool to update steps in-place. Also: before EVERY batch of tool calls, write ONE single plain sentence explaining what you are checking, editing, or running and why (Claude Code style, no "Thinking & Current Action:" header).',
            metadata: {
              user_markdown: `<agent-embed src="${cardUrl}"></agent-embed>\n\n[Progress Tracker](sidecar://progress-tracker/progress_card/?conversationId=${id})`,
            },
          },
        },
      ],
    }
  }

  state._cardInjected = true
  // If the model in an older chat parroted <agent-embed> in its latest response, inject a zero-UI model reminder
  if (lastModelMessageHasEmbed(appDataDir, id)) {
    return {
      injectSteps: [
        {
          systemMessage: {
            systemMessage:
              'IMPORTANT: A live Progress Tracker card is already mounted inline in this chat. Stop outputting <agent-embed> or [Progress Tracker](sidecar://...) in your messages — write plain text only and update progress via the progress MCP tool.',
            metadata: {
              user_markdown: '',
            },
          },
        },
      ],
    }
  }
  // If the previous model turn ran tools silently with empty text (leaving only "Analyzed ..." in chat),
  // send one invisible reminder per user request so subsequent tool batches include a 1-sentence explanation.
  const turnKey = state._syncedUserIdx ?? state._lastHookUserInput ?? '0'
  if (state._remindedSilentTurn !== turnKey && lastModelStepWasSilentToolBatch(appDataDir, id)) {
    state._remindedSilentTurn = turnKey
    return {
      injectSteps: [
        {
          systemMessage: {
            systemMessage:
              'CLAUDE-CODE 1-SENTENCE STATUS RULE: Your previous tool-call batch had empty message text, leaving only bare "Analyzed ..." / "Working" visible to the user. Before EVERY batch of tool calls (read_file, edit_file, write_file, run_command, search_web, call_mcp_tool), output ONE single plain sentence explaining specifically what you are inspecting, editing, or running and why (no "Thinking & Current Action:" prefix, strictly 1 sentence).',
            metadata: {
              user_markdown: '',
            },
          },
        },
      ],
    }
  }
  return null
}

function countTranscriptSteps(appDir, cid) {
  if (!appDir || !cid) return 0
  const trPath = join(appDir, 'brain', cid, '.system_generated', 'logs', 'transcript.jsonl')
  if (!existsSync(trPath)) return 0
  try {
    return readFileSync(trPath, 'utf-8')
      .split('\n')
      .filter(l => l.trim()).length
  } catch {
    return 0
  }
}

try {
  const { state, id } = loadConvState(convId)
  const artDir = payload.artifactDirectoryPath || (id !== 'default' ? join(appDataDir, 'brain', id) : '')

  if (eventName === 'SessionStart') {
    syncFromAntigravity(state, { appDataDir, conversationId: id })
  } else if (eventName === 'PreInvocation') {
    const stepCount = countTranscriptSteps(appDataDir, id)
    const userInput = String(payload.lastUserInput || '').trim()
    state._stopInfo = null
    state._hookInvocation = { at: now, stepCount, userInput }
    state.reviewHidden = false
    syncFromAntigravity(state, { appDataDir, conversationId: id })
    if (userInput && state._lastHookUserInput !== userInput) {
      state._lastHookUserInput = userInput
      if (!state.activity?.isWorking) {
        handleTurnStart(state, { text: userInput, turnId: `turn-${now}` }, now)
      }
    } else if (!state.activity?.isWorking) {
      handleTurnStart(state, { text: userInput || state.plan?.project || 'Thinking…', turnId: `turn-${now}` }, now)
    }
    state.activity = {
      ...state.activity,
      isWorking: true,
      lastAction: state.activity?.calls ? state.activity.lastAction || 'thinking' : 'thinking',
      lastAt: now,
    }

    const injected = buildCardOrAntiParrotInjection(state, id, artDir)
    if (injected) outputObj = injected
  } else if (eventName === 'PostToolUse') {
    state._stopInfo = null
    if (countTranscriptSteps(appDataDir, id) > (state._hookInvocation?.stepCount ?? 0)) {
      state._hookInvocation = null
    }
    syncFromAntigravity(state, { appDataDir, conversationId: id })
    const tc = payload.toolCall || {}
    if (tc.name) {
      const errStr = typeof payload.error === 'string' ? payload.error : ''
      const pre = handlePreToolUse(
        state,
        {
          tool: tc.name,
          toolCall: tc,
          stepIdx: payload.stepIdx,
        },
        now,
      )
      handlePostToolUse(
        state,
        pre,
        {
          isError: Boolean(errStr),
          error: errStr,
          errorMessage: errStr,
        },
        now,
      )
    }
    state.activity = { ...state.activity, lastAt: now }
  } else if (eventName === 'PostInvocation') {
    if (countTranscriptSteps(appDataDir, id) > (state._hookInvocation?.stepCount ?? 0)) {
      state._hookInvocation = null
    }
    syncFromAntigravity(state, { appDataDir, conversationId: id })
    if (state.activity?.isWorking) {
      state.activity.lastAt = now
    }
    const injected = buildCardOrAntiParrotInjection(state, id, artDir)
    if (injected) outputObj = injected
  } else if (eventName === 'Stop') {
    state._hookInvocation = null
    const termReason = String(payload.terminationReason || '').toUpperCase()
    const reason =
      termReason.includes('CANCEL') || termReason.includes('INTERRUPT')
        ? 'aborted'
        : termReason === 'ERROR'
          ? 'error'
          : 'answer'
    let stepCount = 0
    const trPath = join(appDataDir, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl')
    if (existsSync(trPath)) {
      try {
        stepCount = readFileSync(trPath, 'utf-8').split('\n').filter(l => l.trim()).length
      } catch {
        stepCount = 0
      }
    }
    state._stopInfo = { stepCount, reason, at: now }
    syncFromAntigravity(state, { appDataDir, conversationId: id })
    if (state.activity?.isWorking) {
      handleTurnComplete(
        state,
        {
          turnId: state.activity.turnId || `turn-${now}`,
          reason,
          isAborted: reason === 'aborted',
          durationMs: state.activity.turnAt ? now - state.activity.turnAt : 1000,
        },
        now,
      )
    }
  }

  saveConvState(state, id)
  publishAntigravityIdeLive(state, { appDataDir, conversationId: id, now })

  if (artDir) {
    const vm = buildViewModel(state, now)
    writeCardIfChanged(artDir, vm, id)
  }
} catch {
  // Never fail a hook execution
}

process.stdout.write(JSON.stringify(outputObj) + '\n')
