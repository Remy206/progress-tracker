#!/usr/bin/env node
// Progress Tracker MCP Server for Google Antigravity
// Exposes `progress` and `update_plan` tools over JSON-RPC 2.0 stdio.

import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs'
import {
  loadConvState,
  saveConvState,
  syncFromAntigravity,
  hasTranscriptCardEmbed,
  matchPendingMcpConversationId,
  handleProgressTool,
  applyPlanCall,
  buildViewModel,
  pollLiveState,
  publishAntigravityIdeLive,
  getAppDataDir,
  getSidecarUrl,
  ensureServerSession,
} from '../core/tracker.mjs'
import { renderCardHtml } from '../core/card_html.mjs'

ensureServerSession(process.ppid, Date.now(), 'mcp')

const TOOLS = [
  {
    name: 'progress',
    description:
      'Update the user-facing Progress Tracker card in Antigravity. Call at the start of any work with 2+ steps to set a plain-language title and step list, then call with done/doing as each step finishes. Also supports pin/unpin for key files and renders for long jobs.',
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Short plain-language name for the whole task (4-8 words, no file paths or jargon)',
        },
        steps: {
          type: 'array',
          items: { type: 'string' },
          description: 'Full list of steps in plain language, in order. Pass on the first call or when the plan changes.',
        },
        doing: {
          type: 'number',
          description: '1-based index of the step starting right now (marks earlier steps done)',
        },
        done: {
          type: 'number',
          description: '1-based index of the step that just finished (advances to next step)',
        },
        note: {
          type: 'string',
          description: 'Optional 1-sentence friendly status update shown on the card',
        },
        pin: {
          oneOf: [
            { type: 'string' },
            {
              type: 'object',
              properties: {
                path: { type: 'string' },
                label: { type: 'string' },
              },
              required: ['path'],
            },
            {
              type: 'array',
              items: {
                oneOf: [
                  { type: 'string' },
                  {
                    type: 'object',
                    properties: {
                      path: { type: 'string' },
                      label: { type: 'string' },
                    },
                    required: ['path'],
                  },
                ],
              },
            },
          ],
          description: 'Pin 1-5 important files or folders to the bottom of the progress card for 1-click Open / Folder access.',
        },
        unpin: {
          type: 'string',
          description: 'Path or label of a pinned file/folder to remove (or "*" to clear all pins).',
        },
        renders: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              status: { type: 'string', enum: ['running', 'done', 'failed'] },
              done: { type: 'number' },
              total: { type: 'number' },
            },
          },
          description: 'Optional list of render/build jobs with frame/unit progress.',
        },
        conversationId: {
          type: 'string',
          description: 'REQUIRED: Your current Antigravity Conversation ID from <user_information> so this update applies strictly to this chat only.',
        },
      },
      required: ['conversationId'],
    },
  },
  {
    name: 'update_plan',
    description:
      'Compatibility tool to update the step-by-step plan on the Progress Tracker card using structured {step, status} items.',
    inputSchema: {
      type: 'object',
      properties: {
        explanation: {
          type: 'string',
          description: 'Optional short explanation or title for the plan update.',
        },
        plan: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              step: { type: 'string' },
              status: {
                type: 'string',
                enum: ['pending', 'in_progress', 'completed'],
              },
            },
            required: ['step', 'status'],
          },
          description: 'Ordered list of plan steps with their current status.',
        },
        conversationId: {
          type: 'string',
          description: 'REQUIRED: Your current Antigravity Conversation ID from <user_information> so this update applies strictly to this chat only.',
        },
      },
      required: ['plan', 'conversationId'],
    },
  },
]

function updateArtifactHtml(state, convId) {
  if (!convId || convId === 'default') return
  try {
    const appData = getAppDataDir()
    const artDir = join(appData, 'brain', convId)
    mkdirSync(artDir, { recursive: true })
    const cardPath = join(artDir, 'progress-card.html')
    const vm = buildViewModel(state, Date.now())
    const html = renderCardHtml(vm, { sidecarUrl: getSidecarUrl(), conversationId: convId })
    if (existsSync(cardPath)) {
      const prev = readFileSync(cardPath, 'utf-8')
      if (prev === html) return
    }
    writeFileSync(cardPath, html, 'utf-8')
  } catch {
    // non-fatal
  }
}

function buildEmbedGuidance(appDataDir, convId, alreadyEmbedded) {
  if (!alreadyEmbedded && convId && convId !== 'default') {
    const cardUrl = `file:///${join(appDataDir, 'brain', convId, 'progress-card.html').replace(/\\/g, '/').replace(/^\/+/, '')}`
    return `IMPORTANT — This chat started before the inline Progress Tracker card was mounted. Include these exact two lines ONCE at the top of your next message (and NEVER repeat them in later messages):\n<agent-embed src="${cardUrl}"></agent-embed>\n[Progress Tracker](sidecar://progress-tracker/progress_card/?conversationId=${convId})`
  }
  return '(Inline Progress Tracker card updated in place — do NOT output <agent-embed> or [Progress Tracker](sidecar://...) in your reply.)'
}

function sendResponse(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
}

function sendError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n')
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return
  const { id, method, params } = msg

  if (method === 'initialize') {
    sendResponse(id, {
      protocolVersion: params?.protocolVersion || '2024-11-05',
      capabilities: {
        tools: {},
      },
      serverInfo: {
        name: 'progress-tracker',
        version: '0.31.0',
      },
    })
    return
  }

  if (method === 'notifications/initialized' || method === 'initialized') {
    return
  }

  if (method === 'ping') {
    sendResponse(id, {})
    return
  }

  if (method === 'tools/list') {
    sendResponse(id, { tools: TOOLS })
    return
  }

  if (method === 'tools/call') {
    const toolName = params?.name || ''
    const args = params?.arguments || {}
    const appDataDir = getAppDataDir()
    const explicitCid =
      (args.conversationId && /^[0-9a-f-]{8,}$/i.test(args.conversationId) ? args.conversationId : '') ||
      process.env.ANTIGRAVITY_CONVERSATION_ID ||
      matchPendingMcpConversationId(args)

    if (!explicitCid) {
      sendResponse(id, {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Missing required `conversationId`: pass your current Conversation ID from <user_information> so Progress Tracker never touches another chat.',
          },
        ],
      })
      return
    }

    const { state, id: convId } = loadConvState(explicitCid)
    const now = Date.now()

    syncFromAntigravity(state, { appDataDir, conversationId: convId })

    const alreadyEmbedded = Boolean(state._cardInjected) || hasTranscriptCardEmbed(appDataDir, convId)
    state._cardInjected = true
    state._stopInfo = null
    state.activity = {
      ...state.activity,
      isWorking: true,
      turnAt: state.activity?.turnAt || now,
      lastAt: now,
    }

    if (toolName === 'progress') {
      const res = handleProgressTool(state, args, now)
      state._directPlan = {
        plan: structuredClone(state.plan),
        renders: structuredClone(state.renders ?? []),
        at: now,
        userIdx: state._syncedUserIdx ?? -1,
      }
      pollLiveState(state, now)
      saveConvState(state, convId)
      publishAntigravityIdeLive(state, { appDataDir, conversationId: convId, now })
      updateArtifactHtml(state, convId)
      sendResponse(id, {
        content: [
          {
            type: 'text',
            text: `${res.text}\n${buildEmbedGuidance(appDataDir, convId, alreadyEmbedded)}`,
          },
        ],
      })
      return
    }

    if (toolName === 'update_plan') {
      applyPlanCall(state, args, now)
      state._directPlan = {
        plan: structuredClone(state.plan),
        renders: structuredClone(state.renders ?? []),
        at: now,
        userIdx: state._syncedUserIdx ?? -1,
      }
      pollLiveState(state, now)
      saveConvState(state, convId)
      publishAntigravityIdeLive(state, { appDataDir, conversationId: convId, now })
      updateArtifactHtml(state, convId)
      const done = state.plan.steps.filter(s => s.status === 'completed').length
      const total = state.plan.steps.length
      sendResponse(id, {
        content: [
          {
            type: 'text',
            text: `Plan updated: ${done}/${total} steps completed.\n${buildEmbedGuidance(appDataDir, convId, alreadyEmbedded)}`,
          },
        ],
      })
      return
    }

    sendError(id, -32601, `Unknown tool: ${toolName}`)
    return
  }

  if (id !== undefined) {
    sendError(id, -32601, `Method not found: ${method}`)
  }
}

const rl = createInterface({ input: process.stdin, terminal: false })
rl.on('line', line => {
  const trimmed = line.trim()
  if (!trimmed) return
  try {
    const msg = JSON.parse(trimmed)
    handleMessage(msg)
  } catch {
    // ignore malformed lines
  }
})
