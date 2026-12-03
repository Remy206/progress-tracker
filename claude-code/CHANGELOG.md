## 0.36.1 (2026-12-03)
- Ticker: the card's clock keeps ticking while idle, so "x min ago" texts stay current.
- New sibling folder `chat/`: the same card for the Claude Desktop Chat tab, plus Progress Float (always-on-top window).

## 0.35.0 (2026-11-15)
- **Bidirectional Cross-App Sync (Claude <-> Antigravity IDE & Gemini 4 Carbon)**:
  - **Claude Session Live Export (`claude-session-live.json`)**: `flushClaudeSessionLive()` broadcasts active steps, model badge, % progress, and completion/error state to `~/.claude/claude-session-live.json` so Antigravity Desktop displays Claude Code live even for native Claude Desktop/CLI sessions.
  - **Always-On Antigravity & Gemini Bar in Claude Code**: `pollLive()` and the 2s ticker now continuously ingest both `~/.claude/antigravity-live.json` (Gemini delegations / `gemini-bg.mjs`) and `~/.claude/antigravity-ide-live.json` (standalone Antigravity IDE sessions), adopting active/recent external runs even when Claude Code is idle or its summary card is hidden (`!last || hidden` in `drawReview`).

## 0.34.2 (2026-11-14)
- Big bar always shows the whole task: a background job (render) only moves the current step forward and shows its own % on the blue line. Fixes "5/7 steps but 0%".

## 0.34.1 (2026-11-14)
- Long sentences wrap instead of being cut: 💬 message, status line, worker 'now:' line, 'Last update'.

## 0.34.0 (2026-11-13)
- Workers get their own rows (bar + what each does now) after the lead's reply ends.
- Mascot upgrade per model: Haiku sprout, Sonnet headband, Opus crown, Fable crown + cape + sparkles.

## 0.33.0 (2026-11-13)
- Live card shows the plan: segmented step strip + current/next steps list. Details: numbered, coloured steps; only the current step expanded.

# progress-tracker changelog

The current state is at the top. Each version below is one commit in Remy206/claude-config.

## 0.32.0 (2026-11-13)
- **Full 5-Animation Antigravity Mascot Parity (`agyMascotSvg` in `hooks/mascot.ts`)**:
  - Upgraded the Antigravity mascot (`agyMascotSvg`, `agyMascotAlt`, `agyMascotGlyph`) with all 5 rich SMIL animations (`run`, `tired`, `sleep`, `victory`, `ultra`) matching the native Antigravity plugin (`v0.32.0`), adding ion streaks, thruster flame + pulsing halo, blinking visor eyes, coolant sweat + spark for `tired`, drifting pixel `Z`s + docked breathing for `sleep`, confetti + waving wings + `^ ^` eyes for `victory`, and cosmic aura + lightning bolts + rising flames for `ultra`.

## 0.31.0 (2026-11-12)
- **Streamlined Details & Unclipped Header Buttons**:
  - **No Right-Edge Button Clipping (`flexShrink={1} minWidth={0}` + `flexShrink={0}` cluster)**: fixed long titles pushing `Copy` / `Details` / `Review` / `Hide review` off the right edge (`Hid`), and converted `Details` / `Hide details` / `Review` / `Hide review` from faint borderless text into clear bordered pill buttons across Live, Background, and Review cards.
  - **Readable Expandable Details (Zero Wall-of-Text)**: capped step `→` notes to at most 2 single-line truncated (`firstSentence`) entries even in `Review` mode, moved `Recent actions` out of the collapsed Live & Background cards into `Details` (capped at 4–6 single-line entries), decoupled `📦 Outputs (N)` from auto-dumping inside `Review`, capped visible Outputs to 5 with `+N more` / `Show fewer`, and added a bottom `▴ Hide details` / `▴ Hide review` button.

## 0.30.0 (2026-11-12)
- **Merged `v0.29.3` (Drive bundle) + `v0.28.0` (local UI/UX) parity**:
  - **Native `gemini-bg.mjs` Antigravity Progress Bar (`drawAgyBgJobs`)**: live parsing of `[agy] étape k/N <title> · X actions · <action> · <time>` lines from background `gemini-bg.mjs` tasks with aligned `28×18` Antigravity pixel mascot, `#0D9488 -> #22D3EE` teal bar, step completion dots (`✔ ● ○`), expandable recent-action trail (`▸ X actions`), 4-minute stall indicator, and idle `⏳ Waiting for Antigravity` (`✔ Claude done · waiting ...`) state alongside MCP `drawAntigravity` (`mcp__gemini__*`).
  - **Single-Line Zero-Wrap UI/UX + Aligned Mascots**: kept the aligned `28×18` (`OY = 2.3`) mascots, full-width single-line header row above `[mascot + bar + % + elapsed/ETA]`, compact Step Pill Strip, tabular `timeMeta`, 1-frame ffmpeg probe filter (`isRenderCommand`), and collapsed finished renders (`✔ Renders · N completed`).
  - **Telemetry, Stall Awareness & Filter Pills**: added `stallWhy` + `stallNotify` desktop notifications, auto-dropping `[exited with code N]` background jobs on missed notices, shell-variable guard in `targetOf()`, `bgKnown` `late (~HH:MM)` state, interactive `[CODE]/[TERMINAL]/[READ]/[MCP]/[WEB]` Details filter pills, `progress({ action, actions })` custom telemetry, 2-word French detection (`Oui, teste`), and updated `AssistantMessage` / `prompt.attachment` / `session.receive` hooks.
  - **Bundled Tools**: shipped `tools/gemini-bg.mjs` and `tools/LISEZMOI.txt` inside the plugin and `~/.claude/tools/`.

## 0.28.0 (2026-11-12)
- **Aligned Pixel Mascot & Full-Width Zero-Wrap Single-Line Layout**: tightened `OY = 2.3`, `viewBox="0 0 28 18"`, and `84×54` proportions; moved the full-width Header Row (title + action buttons) above `[mascot + bar]` across `drawLive` and `drawReview`; enforced `wrap="truncate-end"`, `oneLine()` newline collapsing, and zero blank vertical spacers so every sentence stays on a single clean line without wrapping `step X of Y`.
- **Dedicated Antigravity Cross-Agent Progress Bar**: added cyan-indigo (`#0EA5E9` -> `#818CF8`) Antigravity mascot/bar (`drawAntigravity`) whenever Claude Code invokes `mcp__gemini__*` / `mcp__antigravity__*` or `agy` CLI (main loop or helpers), enriched live via `~/.claude/antigravity-live.json` from `gemini-mcp-bridge` (`ask_gemini`, `gemini_review`, `gemini_digest`, `gemini_generate_image`).
- **UI/UX Refinements & Filtering**: added tabular `elapsed · ~ETA left` beside `%`, a compact single-line Step Pill Strip (`✔ 1 · ▶ 2 · ○ 3`), filtered 1-frame `ffmpeg -frames:v 1` / `-f null` / `ebur128` probes out of Renders while collapsing finished live renders into `✔ Renders · N completed`, added richer MCP/FR/JA translations, and reduced idle disk polling (`CLOCK_MS = 2000`).
- **Antigravity Sister Parity (`v0.28.0`)**: synced matching `28×18` mascot alignment, single-line header row (`white-space: nowrap; text-overflow: ellipsis`), `timeMeta`, `stepStrip`, `isRenderCommand` + collapsed renders, and a dedicated terracotta-amber (`#D77757` -> `#F59E0B`) **Claude Code Progress Bar** (`claudeBar`) backed by `~/.claude/claude-bridge-live.json` in `claude-mcp-bridge` (`ask_claude`).

## 0.27.0 (2026-11-11)
- Concrete 1-sentence live actions instead of bare `thinking`: disambiguates `SKILL.md` (`Loading skill: <name>`), frame/generic files (`fg_satsuei_rgba/f_0001.png`), line ranges (`build_v8.py (L10–59)`), and post-tool analysis (`Analyzing ...`, `Verifying changes in ...`, `Reviewing output: ...`).
- Hero layout & full-size `320×18` progress bar: keeps the pixel critter centered side-by-side with the title + progress bar, adds `preserveAspectRatio="none"`, and stacks long status strings cleanly so the bar never squishes horizontally or vertically.
- Linked background renders & restart safety: syncs manual `0/N` renders with matching `bgJobs` (`done/total`) without duplicate `(+1 more)` entries, strips `Mode: REMY/YOUTUBE/WORK` prefixes from summaries, blocks `Read` from spawning false background jobs, auto-completes finished logs, and clears stale working/background state on `session.start`.
- Redesigned pinned & output file cards: up to 5 pins, color-coded `[MP4]`/`[PNG]`/`[AE]`/`[PY]`/`[DIR]` badges, clickable title to open, tail-first paths (`…\folder\file.ext`), `Copy path`, slash-insensitive `✕` unpin with tombstones, `Clear all`, and unified `progress` schema shared with Antigravity.

## 0.26.0 (2026-11-08)
- Silent jobs get a %: learned from how long past jobs of the same kind took (v9b ~ v10), kept across requests.
- The file a job writes is watched: 'writing final_v9b.mp4 · 140 MB, growing' / 'not written yet'.
- First run of a kind says so instead of 'size of job unknown'.

## 0.25.0 (2026-11-08)
- Helpers get a % and time left: their to-do list when they keep one, else actions vs. how many past helpers needed (learned, kept across requests).
- Raw commands shown readable (no cd prefix, file names instead of full paths).

## 0.24.0 (2026-11-08)
- Servers/receivers: 🟢 listening, never a stall warning (detected from the label too).
- ffmpeg renders: % and time left from Duration + time= in the log.
- Helpers: actions count, elapsed, what they are doing now and when.
- ⚠ only after 15 min of silence from a job that has printed before; no more "no end time known" (frame N / agents done / size unknown).

## v0.23.1 (8 Nov 2026)
- Background %: shows progress done like the normal bar ("40% · about 3m left"), not "% left".

## v0.23.0 (8 Nov 2026)
- Background card headline names the work ("⏳ Wait until the Gemini app limit resets (+1 more)"), never "working in the background". Right of the bar: "X% left · about N left (at 21:19)" when the end is known (N/M, sleep/timeout length, or a clock time in the command or Claude's words), else "running 18m · no end time known". Servers/receivers say "listening" with no stall warning.

## v0.22.0 (8 Nov 2026)
- Background work is always blue. The big bar says how much is left ("60% left · about 2m left") and, while Claude works and a render with known progress runs, the main bar follows that render with an "In the background" line.

## v0.21.1 (8 Nov 2026)
- The card title is never the generic "Working on your request" when something is known: a background job waking Claude keeps the task title; with no title it shows the current step, else Claude's latest sentence, else the running render.

## Where it stands (7 Nov 2026, v0.19.2)
- Runs in Claude Code only: the desktop Code tab and the terminal. The normal Chat and Cowork don't run plugins.
- Layout: the card sits in the band under the chat. No bar in the chat's working line.
- Card states:
  - **Working**: live bar, step lines and critter.
  - **Still working in the background**: commands, watchers, workflows and render logs are followed live, with Details and Copy.
  - **Victory**: lasts 1 minute.
  - **Idle**: a sleeping bar.
  - **Compact line**: shown above question boxes.
- Outputs tab: files made, pictures and renders come first, then the step logs.
- Copy buttons. No fix buttons.
- Language: EN, FR or JA, detected from the user's messages.
- Ultracode super mode: aura critter, violet-to-gold bar and a badge.
- Tests: 25/25 pass (`claude plugin test .`). Validate with `claude plugin validate .`.
- Known constraints:
  - replay-theater must stay disabled in `~/.claude/settings.json`. Its band hook skips `next()`, which hides this card.
  - Open chats keep the version they started with until they are reopened.
  - Ultracode is switched on and off by the user in the model picker. The card only follows it.

## History
| Version | Date | Change |
|---|---|---|
| 0.1 | 6 Nov | First plugin, local marketplace `remy-local` |
| 0.12.0 | 6 Nov | Victory animation; idle bar with a sleeping critter |
| 0.12.1 | 6 Nov | A normal finish counts as 100 %; the idle bar resets to 0 % after the victory |
| 0.12.2 | 7 Nov | Victory even when the run's start was lost; victory lasts 1 min |
| 0.13.0 | 7 Nov | No bar in the chat's working line; card under the chat only |
| 0.13.1 | 7 Nov | The band never hides itself; safe fallback plus an error note |
| 0.14.0 | 7 Nov | Outputs tab (renders, images, documents, each with a short description) |
| 0.14.1 | 7 Nov | One entry per file whatever the slashes |
| 0.15.0 | 7 Nov | "Still working in the background" card; jobs and render logs followed live |
| 0.16.0 | 7 Nov | Fix buttons removed; only API errors and refusals count as problems |
| 0.16.1 | 7 Nov | Files, pictures and renders come before the step logs |
| 0.17.0 | 7 Nov | Copy buttons |
| 0.18.0 | 7 Nov | The card follows the user's language (EN/FR/JA) |
| 0.18.1 | 7 Nov | Compact line above question boxes |
| 0.18.2 | 7 Nov | Bigger background card with Details and Copy |
| 0.19.0 | 7 Nov | Ultracode super mode |
| 0.19.1 | 7 Nov | `ultra` preview switch on the progress tool |
| 0.19.2 | 7 Nov | Workflows tracked; no false "finished" while work goes on; summaries skip tables |

## Files
- `hooks/register.tsx`: the card, events, background tracking and the `progress` tool
- `hooks/i18n.ts`: language detection and translations
- `hooks/mascot.ts`: critter moods (run, tired, sleep, victory, ultra)
- `types/index.d.ts`: state contract
- `tests/progress.test.tsx`: 25 tests
