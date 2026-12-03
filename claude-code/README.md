# progress-tracker

A progress card for Claude Code (`v0.31.0`). While Claude works it shows, right under the chat:
the aligned Claude Code pixel critter (runs while working, sweats on a real problem), the project and
step, a green bar with %, elapsed time & ETA, Claude's latest update in one single-line strip, a small critter +
bar per helper agent, a dedicated cyan/teal **Antigravity** progress bar whenever Claude delegates via `mcp__gemini__*` or `gemini-bg.mjs`, and interactive category filter pills in **Details**.
When Claude finishes it shrinks to one line with the run's one-sentence summary and a
**Review** button for the whole run, and an **📦 Outputs** tab listing every render, image and
document the task made or changed, with what it is for and Open / Folder buttons.
as text. When Claude's reply ends but work goes on (a background render, a watcher, a planned
check-back), the card says **⏳ Still working in the background** and follows each job live
from its output (N/M, frame N, %, or its last line), with a warning when the output goes quiet.
The card speaks the language you write in (English, French, Japanese), detected from your
messages; what Claude writes stays as Claude wrote it. In **Ultracode** the critter goes super mode (violet-gold aura, glowing eyes, sparks, faster run)
and the bar turns violet to gold with sparks. `/progress` toggles the details.

## Restore on a new PC (or the Mac)

This folder lives in the `claude-config` repo, synced by fb-sync into `~/.claude/remy-plugins`.
After fb-sync has pulled it, run once:

```
claude update
claude plugin marketplace add ~/.claude/remy-plugins
claude plugin install progress-tracker@remy-local -s user
```

Then start a new chat. Needs Claude Code 2.1.317 or newer (older versions refuse to load it).

## Change it

Edit the files here, bump `version` in `.claude-plugin/plugin.json`, then:

```
claude plugin validate ~/.claude/remy-plugins/progress-tracker
cd ~/.claude/remy-plugins/progress-tracker && claude plugin test .
claude plugin marketplace update remy-local
claude plugin update progress-tracker@remy-local
```

Chats already open keep the version they started with until they restart.
