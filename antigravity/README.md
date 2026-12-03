# Progress Tracker for Google Antigravity (`v0.31.0`)

A visual progress bar, aligned animated pixel critter, dedicated **Claude Code (`claudeBar`)** cross-agent tracker, helper agent & swarm monitor, smart background render tracker, and 1-click output files card adapted natively for **Google Antigravity (AGY)**.

## Features

- **Animated Pixel Critter & Progress Bar**:
  - 5 critter moods (`run`, `tired`, `sleep`, `victory`, and golden `ultra` Super Mode for `/boost` / Ultracode) with SVG animations and compact glyph fallback (`AGY_PROGRESS_COMPACT=1`).
  - Smooth SVG progress bar with shimmer, red problem state, blue background/team state, and violet-to-gold Ultracode gradient with flying white sparks.
- **Plain-Language Step Tracking & ETA**:
  - Exposed via the eager `progress` and `update_plan` MCP tools plus automatic sync from Antigravity's `task.md` checklist and `transcript.jsonl`.
  - Calculates live completion percentage and time remaining from completed step durations (`measure`).
- **Hiccups vs. Real Problems**:
  - 1–2 tool errors that the agent recovers from are shown calmly as *"1 hiccup, Claude is handling it"*.
  - 3 failures in a row, an API/turn error, or 3+ minutes without activity triggers the red problem state with plain-language error titles.
- **Helper Agents, Workflows & Native Swarms**:
  - Automatically tracks Antigravity `invoke_subagent`, `run_workflow`, and native `swarm` workers with per-helper mini critters, mini progress bars, action counts, expandable recent logs, and learned duration/action estimates (`helperHistory`).
- **Background Jobs & Media Renders**:
  - Tracks `ffmpeg`, `remotion render`, `aerender`, `hyperframes render`, `blender -b`, background `run_command` tasks, and `schedule` timers.
  - Parses live output logs (`N/M`, `%`, `Duration` + `time=`, `frame N`), monitors target media file growth (`writing X.mp4 · 140 MB, growing` / `not written yet`), detects servers/listeners (`🟢 listening (silence is normal)`), and learns job durations (`jobHistory`).
- **Outputs Tab & Pinned Key Files (`⭐` / `📁`)**:
  - Automatically collects files created or edited during the turn, sorted into Videos (`🎬`), Images (`🖼`), Audio (`🔊`), Documents (`📄`), and Files (`📦`), with 1-click **Open**, **Folder**, and **Copy path** buttons.
  - Pin up to 5 important files or folders via `progress({ pin: ... })` or auto-detected user file paths.
- **Multilingual (`en`, `fr`, `ja`)**:
  - Auto-detects English, French, or Japanese from the user's messages and translates all UI chrome, status lines, and relative times while keeping the agent's own words untouched.

## Antigravity Extension Points

| Component | Path | Purpose |
| :--- | :--- | :--- |
| Plugin Manifest | `plugin.json` | Registers `progress-tracker` v0.26.0 in Antigravity |
| Sidecar Web UI | `sidecars/progress_card/` | Live Auxiliary Pane UI (`[Progress Tracker](sidecar://progress-tracker/progress_card/)`) |
| Lifecycle Hooks | `hooks.json` + `hooks/hook.mjs` | Hooks `SessionStart`, `PreInvocation`, `PostInvocation`, `PreToolUse`, `PostToolUse`, `Stop` and writes `<artifactDir>/progress-card.html` |
| MCP Server | `mcp_config.json` + `mcp/server.mjs` | Stdio MCP server providing eager `progress` and `update_plan` tools |
| Agent Rules | `rules/AGENTS.md` | Guides the agent to call `progress` on multi-step tasks |
| `/progress` Skill | `skills/progress/SKILL.md` | Slash command skill to open/embed/update the progress card |
| Core Engine | `core/tracker.mjs`, `core/mascot.mjs`, `core/i18n.mjs`, `core/card_html.mjs` | Pure ESM state machine, view model builder, SVG generator, and i18n engine |
| Test Suite | `tests/progress.test.mjs` | Automated `node:test` suite (`npm test`) |
