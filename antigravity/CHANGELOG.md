# Changelog

## 0.33.0 (2026-11-15)
- **Bidirectional Cross-App Sync & Gemini Delegation Monitor**:
  - **Claude Code Native Session Sync (`claude-session-live.json`)**: `pollClaudeLiveFile()` now merges both `claude-bridge-live.json` (`ask_claude`) and live native Claude Code sessions (`claude-session-live.json`), using exact step percentages when provided.
  - **Gemini Delegation Monitor Strip (`agyDelegations`)**: reads `~/.claude/antigravity-live.json` and renders active/recent Claude -> Gemini 4 Carbon delegations directly inside the Antigravity card & sidecar with one-click `Monitor` (`MONITOR.md`) and `Chat ID` (`conversation://<convId>`) buttons.
  - **Antigravity IDE Broadcast (`antigravity-ide-live.json`)**: `publishAntigravityIdeLive()` broadcasts live Antigravity Desktop IDE runs from `hook.mjs`, `mcp/server.mjs`, and `main.mjs` so Claude Code shows Antigravity's bar even when Antigravity works independently.
  - **Live Inline Card Refresh Fix**: fixed `card_html.mjs` `lastSig` and `main.mjs` `vmFingerprint` + `syncActiveConversations` peer file polling so `claudeBar` and `agyDelegations` update live even while Antigravity itself is idle.

## 0.32.0 (2026-11-13)
- **Native Antigravity Animated Pixel Mascot Across All Views**:
  - **Replaced Claude's terracotta critter with Antigravity's cyan-indigo hovering bot** (`#38BDF8` / `#818CF8` inside aligned `viewBox="0 0 28 18"` with crisp `scale(1 2)` pixels) across all Antigravity cards (`live`, `background`, `idle`, `review`, `compact`, and helper subagents) plus updated `mascotAlt` and `[◈‿◈]` glyphs.
  - **All 5 Rich SMIL Animations (`run`, `tired`, `sleep`, `victory`, `ultra`)**:
    - `run`: thruster hover, ion speed streaks, alternating pulsing wing stabilizers, natural eye blinks, pulsing thruster jet & anti-gravity ground halo.
    - `tired`: overheated `#E2553F` trim, drooping wings, squinted flickering eyes, trembling shudder, 3 falling `#7CC8FF` coolant sweat drops, and overheat spark.
    - `sleep`: docked low breathing scale, tucked standby wings, closed visor bars, and 3 rising pixel `Z`s.
    - `victory`: celebratory bounce jump, waving rotated wings, happy `^ ^` eyes, gold smile bar, pulsing halo, and 9 animated confetti pieces.
    - `ultra`: cosmic radial aura (`#9B5CFF` / `#FFC94A`), faster hover, 4 high-speed trails, 8 rising plasma flames, crackling cyan lightning bolts, and glowing supercharged eyes.
  - **Cross-Agent Separation + Reliable Mood Sync**: `buildClaudeBar()` keeps Claude's terracotta critter exclusively for `ask_claude` delegations, and inline card live polling (`card_html.mjs`) now includes `vm.mood` and `vm.isCompact` in its diff signature so mascot transitions (`victory` -> `sleep`) refresh automatically.

## 0.31.0 (2026-11-12)
- **Streamlined Details & Unclipped Header Buttons (`pt-actions` + `pt-btn-details`)**:
  - **Collapsed by Default (`vm.details = null` when `!state.expanded`)**: live and background cards stay clean until `Details` is clicked; inline embed card uses `let detailsOpen = Boolean(VM.expanded || VM.reviewOpen)` with a highlighted `.pt-actions > .pt-btn-details` header button instead of `Actions (N)` / `Hide log`.
  - **Zero Button Clipping**: locked `.pt-head-row { width: 100%; overflow: hidden; }` and `.pt-actions { flex-shrink: 0; }` in both inline HTML and sidecar CSS so `Details`, `Copy`, `Review`, and `✕` stay fully visible regardless of title length.
  - **Concise Single-Line Details + Independent `📦 Outputs`**: capped step `→` notes to at most 2 single-line truncated (`firstSentence`) entries even in `Review` mode, capped recent actions to 6 single-line `pt-one-line` entries, stopped duplicating `Outputs` inside `Review`, and added a bottom `▴ Hide details` / `▴ Hide review` button.

## 0.30.0 (2026-11-12)
- **Full v0.30.0 Parity, Cross-Agent Claude Bar, & Live Sidecar Hot-Reload**:
  - **Single-Line Zero-Wrap Card & Aligned `28×18` Mascots**: kept the aligned `viewBox="0 0 28 18"` pixel mascots on `.pt-hero-row`, single-line truncated header/status/strips (`white-space: nowrap; text-overflow: ellipsis`), compact step pills, tabular `timeMeta`, 1-frame `ffmpeg` probe filtering, and collapsed finished renders (`✔ Renders · N completed`).
  - **Dedicated Claude Code Progress Bar (`claudeBar`)**: terracotta-amber (`#D77757 -> #F59E0B`) Claude Code bar inside the Antigravity card synced live via `~/.claude/claude-bridge-live.json` whenever Antigravity invokes `ask_claude`.
  - **Parity Fixes & Hot-Reload**: added shell-variable guard in `targetOf()`, auto-drop for `[exited with code N]` logs in `pollLiveState()`, overdue `late (~HH:MM)` indicator in `bgKnown()`, 2-word French detection in `detectLang()`, `uiVersion: '0.30.0'` + mtime-based `?v=` cache-busting in `sidecars/progress_card/main.mjs`, and `upgradeLegacyVm()` in `app.js` and `card_html.mjs`.

## 0.26.0-agy (Antigravity Adaptation)
- Ported `progress-tracker` v0.26.0 from Claude Code (`@anthropic/ink` DOM slot) to native **Google Antigravity (AGY)**:
  - Added **Auxiliary Pane Sidecar UI** (`sidecars/progress_card/`) using `sidecar_sdk` (`sidecar://progress-tracker/progress_card/`).
  - Added **Lifecycle Hooks** (`hooks.json` + `hooks/hook.mjs`) for `SessionStart`, `PreInvocation`, `PostInvocation`, `PreToolUse`, `PostToolUse`, and `Stop`.
  - Added **Inline HTML Card Renderer** (`core/card_html.mjs`) generating `<artifactDir>/progress-card.html` for `<agent-embed>`.
  - Added **Stdio MCP Server** (`mcp_config.json` + `mcp/server.mjs`) exposing eager `progress` and `update_plan` tools.
  - Added **Antigravity Transcript, Subagent, Swarm, and `task.md` Synchronizer** (`syncFromAntigravity` in `core/tracker.mjs`) supporting Antigravity tools (`run_command`, `read_file`, `write_file`, `edit_file`, `grep_search`, `find_by_name`, `invoke_subagent`, `send_message`, `manage_task`, `schedule`, `swarm`, `search_web`).
  - Preserved 100% of v0.26.0 features: pixel critter moods (`run`, `tired`, `sleep`, `victory`, `ultra`), SVG progress bar with Ultracode sparks, `en`/`fr`/`ja` auto-translation, hiccup vs. problem detection, background render log/file-growth tracking, learned `jobHistory` and `helperHistory`, Outputs tab, and Pinned Key Files.
