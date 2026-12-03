---
name: progress
description: Open, update, or inspect the Progress Tracker card in Antigravity (live progress bar, pixel critter, step checklist, helper agents, background renders, and output files). Triggered by /progress or when the user asks to see task progress or pin files.
---

# Progress Tracker (`/progress`)

The `progress-tracker` plugin automatically injects a single inline Progress Tracker card per conversation via its `PreInvocation` hook and keeps both the inline card and docked sidecar panel synced automatically.

## Actions

1. **Update Steps, Notes, Renders, or Pinned Files (Every Multi-Step Task)**:
   Always pass `conversationId` from `<user_information>` when calling the `progress` MCP tool (`progress-tracker_progress-tracker` -> `progress`):
   - Set or update the plan: `progress({ title: "...", steps: ["..."], doing: 1, conversationId: "<Conversation ID>" })`
   - Advance a step: `progress({ done: 1, doing: 2, note: "...", conversationId: "<Conversation ID>" })`
   - Pin or unpin key files/folders: `progress({ pin: { path: "...", label: "..." }, conversationId: "<Conversation ID>" })` or `progress({ unpin: "...", conversationId: "<Conversation ID>" })`

2. **Docked Live Sidecar Panel**:
   Surface the clickable sidecar pill when helpful so the user can dock the live auto-refreshing panel in the side pane:
   [Progress Tracker](sidecar://progress-tracker/progress_card/)

3. **Explicit `/progress` Re-Embed Only**:
   Do **NOT** output `<agent-embed>` during normal turns (the `PreInvocation` hook already injects one per conversation). Only emit `<agent-embed src="file:///<Artifact Directory Path>/progress-card.html"></agent-embed>` if the user explicitly invokes `/progress` or asks to re-display the card at the bottom of a long chat.
