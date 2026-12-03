---
trigger: always_on
---

# Progress Tracker — Antigravity Agent Rules

The **Progress Tracker** plugin automatically injects ONE live visual progress card at the top of each conversation via its `PreInvocation` hook and updates it continuously via hooks, MCP, and its background sidecar.

## Always-On Behavior for Every Conversation

1. **Start of any multi-step task (2+ steps)**:
   - Call the `progress` MCP tool (`progress-tracker_progress-tracker` -> `progress`) right at the start of the task, ALWAYS passing your current `conversationId` from `<user_information>`:
     `progress({ title: "Short plain-language task name", steps: ["Step 1", "Step 2", ...], doing: 1, conversationId: "<Conversation ID>" })`
   - Write titles and steps in **plain, everyday language** (4–8 words per step, no file paths or code jargon).
2. **As each step completes**:
   - Call `progress({ done: 1, doing: 2, note: "Short status update", conversationId: "<Conversation ID>" })` as each step finishes so the progress bar, percentage, and step checklist stay accurate in real time.
3. **NEVER Emit Duplicate `<agent-embed>` Cards**:
   - The `PreInvocation` lifecycle hook automatically renders the single `<agent-embed>` card and `[Progress Tracker](sidecar://progress-tracker/progress_card/)` link **once per conversation**.
   - **Do NOT output `<agent-embed src=".../progress-card.html">` in your own messages** unless the user explicitly types `/progress` or asks you to re-post the card below. This guarantees zero duplicate cards in chat.
4. **Claude-Code 1-Sentence Live Status Before Every Tool Batch**:
   - Never execute a silent tool-only turn (`content: ""`), which leaves only bare `Analyzed ...` / `Working` in the chat UI.
   - Before **every** batch of tool calls (`read_file`, `edit_file`, `write_file`, `run_command`, `search_web`, `call_mcp_tool`), write **strictly ONE plain, specific sentence** in the chat message stating what you are inspecting, editing, or running and why (matching the Progress Tracker live bubble — no `Thinking & Current Action:` header or multi-paragraph preamble).
5. **Important files & folders (`pin`) & Renders (`renders`)**:
   - Pin up to 5 key output files or project folders via `pin: { path: "C:/full/path/to/file", label: "Short Name" }`.
   - Background shell commands (`ffmpeg`, `remotion render`, `hyperframes render`, `aerender`, `blender -b`) are auto-detected, or pass `renders: [{ id: "main", label: "Rendering video", status: "running", done: 120, total: 300 }]`.
