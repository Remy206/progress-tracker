# Progress card for the Claude Desktop Chat tab

The Claude Code progress card (same critter, bar, steps, renders, pinned files), for the **Chat** tab of Claude Desktop, plus **Progress Float**: a small always-on-top window that keeps the card visible while the chat scrolls.

- `server.mjs`: zero-dependency MCP server (stdio) with an MCP App view (`card.html`, `ui://progress-chat/card.html`). Reuses the Claude Code plugin's `mascot.ts` and `i18n.ts` (from `../claude-code/hooks` or `../progress-tracker/hooks`).
- `float/`: Progress Float, a native macOS panel (Swift, WebKit). It runs `server.mjs --http 4478` (127.0.0.1 only) and shows the same card.
- `test/`: a mock MCP Apps host to try the card without Claude Desktop.

## How it works

- `progress`: shows the card in the chat. Call it **once per conversation**.
- `progress_update`: every later step, note, render, pinned file and new task. No new card: the card updates in place, and goes idle (sleeping critter, last task) 20 s after a task ends.
- Card state lives in `~/.claude/progress-chat-state.json`, because Claude Desktop can run several copies of the server.
- Running Claude Code sessions (from the Claude Code plugin's `~/.claude/claude-session-live.json`) show on the card too.
- Each update relaunches Progress Float if it was quit (at most every 15 s; `PROGRESS_FLOAT_OFF=1` turns this off). A window closed with ✕ comes back at the next update.

Claude Desktop's Chat only offers `inline` and `fullscreen` display modes for MCP Apps, so an in-chat card scrolls with the conversation. Progress Float is the always-visible view.

### Where Progress Float sits

- **Exact mode (recommended):** allow Progress Float in System Settings > Privacy & Security > Accessibility (◉ menu > "Calage exact (Accessibilité)…"). It then reads Claude Desktop's page:
  - the Chat/Code switch: it fades out in the **Code** tab (Claude Code has its own card);
  - the page address: hidden on the new-chat page (`/new`), projects or settings; shown only in a conversation (`/chat/<id>`);
  - the Chat input box: the card sits 8 pt above it, exactly as wide, and follows the sidebar and a multi-line input;
  - the conversation where the current task started: full card there, a one-line card (critter, bar, %, task) in other conversations.
  - when the task is done (and while idle) the card folds to one line in the same place above the input, so it covers as little of the answer as possible; the next task opens it again.
- Without Accessibility it docks at measured spots above the Chat input and follows the Claude window, but cannot tell Chat from Code.
- It also hides when another app is in front or Claude is on another Space, with a short fade.
- Drag it by the top strip. Dropped on the Claude window, it keeps that spot relative to the window (near the input it snaps back onto it). Dropped outside, it stays where you put it.
- Height changes are smoothed: it grows at once and shrinks only after the smaller size has held for 1.5 s.
- `float/build.sh` signs with the identity named by `PROGRESS_FLOAT_SIGN` (default "Progress Float Local Signing", a self-signed code-signing certificate in the login keychain) so the Accessibility permission survives rebuilds; without it, it signs ad hoc and macOS asks again after each build.
- Logs: `~/Library/Logs/ProgressFloat/events.log` (tab, page, input frame). While `~/.claude/progress-float-axdump` exists it dumps Claude's accessibility tree every 3 s (30 max) for debugging.

## Install (macOS)

Needs Node >= 22.6 (`--experimental-strip-types`) and the Xcode command line tools (`swiftc`).

1. Put this folder next to the Claude Code plugin folder (`claude-code/` or `progress-tracker/`).
2. Add the server to `~/Library/Application Support/Claude/claude_desktop_config.json`:
   ```json
   "mcpServers": {
     "progress-chat": {
       "command": "/usr/local/bin/node",
       "args": ["--experimental-strip-types", "--no-warnings", "/absolute/path/to/chat/server.mjs"]
     }
   }
   ```
3. Build Progress Float: `./float/build.sh`, then open `float/Progress Float.app`. Its ◉ menu bar item shows, hides, reloads or quits it.
4. Restart Claude Desktop.
5. Add to your Chat preferences:
   > Progress card (progress-chat): call `progress` ONCE per conversation, at the first task (`project` <= 55 chars, `steps`, `model`). After that never call `progress` again: use `progress_update` for every step (`advance: true` + a one-line `note`), files (`file` + `fileLabel`), renders, the end (every step done) and every new task (new `project` + `steps`). Answer in the user's language.

Optional, open at login: a LaunchAgent that runs `/usr/bin/open -g -a "/absolute/path/to/chat/float/Progress Float.app"` with `RunAtLoad`.

## Windows

Progress Float for Windows lives in `float-win/`. Nothing to download: it is built with the C# compiler that ships with Windows, and it shows the card in a Microsoft Edge app window.

- `ProgressFloat.exe` runs `server.mjs --http 4478`, opens the card in Edge (own profile in `%LOCALAPPDATA%\ProgressFloat\browser`) and puts that window inside a borderless host window. The host crops Edge's title bar, stays on top, has no taskbar button and never takes the focus.
- It docks 8 px above the Chat input of the Claude window (the same spots as on macOS, scaled to the monitor's DPI) and follows the window when it moves or resizes.
- Claude Desktop on Windows does not expose its page to UI Automation, so the window cannot read the Chat/Code switch or the page address. It relies on the Chat card instead (`~/.claude/progress-chat-vis.json`):
  - `visible`: a card is on screen in the Chat, so the full card shows;
  - `hidden` (Code tab, another view) or unknown: hidden;
  - `gone` (another conversation, new chat): one line while a task runs, hidden when it is done.
- It shows only while Claude (or the float itself) is the foreground window and Claude is not minimized.
- The tray icon (green ring): left-click shows or hides the card. Right-click opens a menu to show or hide it, dock it for the sidebar open or collapsed, reload or quit.
- Every card update relaunches it if it was quit (`server.mjs`, at most every 15 s; `PROGRESS_FLOAT_OFF=1` turns this off).
- Settings (environment variables): `PROGRESS_FLOAT_BROWSER` (another Chromium browser), `PROGRESS_FLOAT_NODE`, `PROGRESS_FLOAT_CAPTION` (the title bar height in DIP, default 33), `PROGRESS_FLOAT_TEST="x,y,w"` (shows the card at that spot whatever Claude does, for testing).
- Log: `%LOCALAPPDATA%\ProgressFloat\events.log`.

Install:

1. Put this folder next to the Claude Code plugin folder.
2. Build: `powershell -ExecutionPolicy Bypass -File float-win\build.ps1`.
3. Add the server to Claude Desktop's config. For the Microsoft Store app, the file is `%LOCALAPPDATA%\Claude-Data\claude_<id>\claude_desktop_config.json`; otherwise it is `%APPDATA%\Claude\claude_desktop_config.json`. Use forward slashes in the paths:
   ```json
   "mcpServers": {
     "progress-chat": {
       "command": "C:/Program Files/nodejs/node.exe",
       "args": ["--experimental-strip-types", "--no-warnings", "C:/absolute/path/to/chat/server.mjs"]
     }
   }
   ```
4. Restart Claude Desktop and add the Chat preference from step 5 of the macOS install.

## Test without Claude Desktop

```bash
node test/harness.mjs 4477
```

Open http://localhost:4477/?theme=dark and run `runScenario()`, `finishScenario()` and `secondTask()` in the console. The harness runs two copies of the server, like Claude Desktop.

## Security

- The HTTP mode listens on 127.0.0.1 only. `POST /call` needs the `x-progress-float: 1` header, which other web pages cannot send without a CORS preflight that the server never answers. It only serves `progress_state` and `progress_open`.
- `progress_open` only opens files that are shown on the card.
