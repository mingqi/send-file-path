# Send File Path

An [Orca](https://github.com/stablyai/orca) plugin for macOS. One key sends the file you are
reading, and the lines you selected, to the AI agent in the terminal.

1. Open a file in Orca. Select some lines (or select nothing).
2. Press **Cmd+Option+K**.
3. The agent terminal's input now holds a file mention, and the terminal has the keyboard:

   ```
   @spec/roads.md#L18-24
   ```

Enter is not pressed: you go on typing your question.

| You selected | What is typed |
|---|---|
| Lines 18 to 24 | `@spec/roads.md#L18-24 ` |
| Part of line 18 | `@spec/roads.md#L18 ` |
| Nothing | `@spec/roads.md ` |

It works in the Source editor and in the Rich Editor (Markdown).

## What you need

- macOS.
- Orca 1.4.259 or newer, with plugins turned on (Settings → Plugins).
- [Homebrew](https://brew.sh), to install Hammerspoon.
- An agent that runs in an Orca **terminal** (for example Claude Code). Orca chat tabs are not
  supported.

## Install

The plugin has two parts. Both are needed.

- **The Orca plugin** (`src/`) finds the file and the lines, and types into the terminal.
- **A Hammerspoon script** (`hammerspoon/`) catches the key and reads the selection. The key
  cannot be an Orca shortcut: Orca's Rich Editor keeps plugin shortcuts from firing.

### Step 1. Get the code

```sh
mkdir -p ~/orca/plugins
git clone https://github.com/mingqi/send-file-path ~/orca/plugins/send-file-path
```

The steps below use this folder. If you use another folder, change the path in step 4 too.

### Step 2. Load the plugin into Orca

```sh
/Applications/Orca.app/Contents/Resources/bin/orca plugin dev load ~/orca/plugins/send-file-path
```

The first run stops with `approval_required`. It lists what the plugin may do, and a
fingerprint. Read the list. Then run the command again with the fingerprint:

```sh
/Applications/Orca.app/Contents/Resources/bin/orca plugin dev load ~/orca/plugins/send-file-path --approve <fingerprint>
```

The plugin asks for this:

| Grant | Used for |
|---|---|
| Run its own Node code (`trusted-worker`) | Read Orca's saved state and the file |
| `agent:read` | Find the agent terminal |
| `terminal:send` | Type the file mention |
| `workspace:write` | Focus the terminal |

### Step 3. Install Hammerspoon

```sh
brew install --cask hammerspoon
open -a Hammerspoon
```

### Step 4. Add the key to Hammerspoon

Put this in `~/.hammerspoon/init.lua` (make the file if it is not there):

```lua
require("hs.ipc")
dofile(os.getenv("HOME") .. "/orca/plugins/send-file-path/hammerspoon/send-file-path.lua")
```

Then pick **Reload Config** in Hammerspoon's menu bar icon.

### Step 5. Let Hammerspoon control Orca

1. Open System Settings → Privacy & Security → Accessibility.
2. Turn **Hammerspoon** on. Add it with `+` if it is not in the list.
3. On newer macOS, open Hammerspoon's row. Add **Orca** with `+`, and set it to always allow.
   With "Ask First", macOS asks again every day.
4. If macOS asks "Allow Hammerspoon to control Orca?" on the first key press, allow it.

### Step 6. Start Hammerspoon at login

In Hammerspoon's menu bar icon, open Preferences and tick **Launch Hammerspoon at login**.

The key works only while Hammerspoon runs.

### Step 7. Try it

1. Open a file in an Orca workspace that has an agent terminal.
2. Select two lines. Press Cmd+Option+K.
3. The terminal input shows `@<path>#L<first>-<last> `.

## Rules

- **Which file.** The file tab you clicked last in the focused workspace. Orca saves this about
  one second after the click, so a key press right after a click can send the file before it.
- **Which lines.** The plugin looks for the selected text in the file. The first match gives
  the lines. If the same text is in the file twice, the first place wins.
- **Rich Editor.** The selected text has no Markdown marks. So the plugin compares letters only:
  it drops `#`, `*`, `-`, list bullets, table bars, link targets and all spaces on both sides.
- **Numbered lists.** A selection over several numbered items comes as one line, with the
  numbers inside the text. When the rule above finds nothing, the plugin drops every digit and
  mark too, and compares the letters that are left.
- **No match.** Only the path is typed.
- **Which terminal.** The agent terminal of the focused workspace. With more than one, the one
  focused last.
- **Path.** Relative to the workspace folder. A file outside it gets its full path.
- **Other apps.** The key is active only while Orca is in front.

## When it does not work

| What you see | Cause | Fix |
|---|---|---|
| Nothing happens | Hammerspoon is not running | `open -a Hammerspoon` |
| Nothing happens | Hammerspoon may not control Orca | Step 5 |
| "Send File Path failed: ..." on screen | The plugin is not loaded | Step 2 |
| "no active file in this workspace" | No file tab was opened in this workspace | Click a file tab, wait a second |
| "no agent terminal in this workspace" | The agent runs in a chat tab, or there is none | Start an agent in a terminal |
| The path has no lines | The selected text was not found in the file | See the log below |
| The wrong file | The key came under a second after the click | Wait a moment |

The plugin's log shows each key press, how long it took, and any selected text that was not
found:

```sh
/Applications/Orca.app/Contents/Resources/bin/orca plugin logs local.send-file-path
```

## Limits

- **It reads Orca's saved state, not a plugin API.** Orca has no API for "the active file". The
  plugin reads `~/Library/Application Support/orca/profiles/local-default/profile-state.db`.
  An Orca update can change this file and break the plugin. Fix `src/state.ts` then.
- **It is a development plugin.** The key calls `orca plugin dev request`, which works only for
  a plugin loaded with `orca plugin dev load`.
- **Only the default Orca profile** (`local-default`) is read.
- **The clipboard.** Hammerspoon first asks macOS for the selected text. If the app gives none,
  it presses Cmd+C for you and then puts the old clipboard back.

## How it works

You can skip this part if you only use the plugin.

1. Hammerspoon catches Cmd+Option+K (`hammerspoon/send-file-path.lua`).
2. It reads the selected text of the focused control (`AXSelectedText`).
3. It runs
   `orca plugin dev request local.send-file-path send --data '{"copied":"<selected text>"}'`.
4. The plugin's worker (`src/worker.ts`) answers the request:
   1. `src/state.ts` reads the focused workspace, its active file and its tabs from Orca's
      saved state, with `/usr/bin/sqlite3`.
   2. `src/pick.ts` finds the lines of the selected text, builds the mention, and picks the
      terminal.
   3. The worker calls `terminal.sendText` and `terminal.focus`.

The palette command "Send Active File Path to Agent" does the same, with the clipboard's text
in place of the selection.

## Develop

```sh
npm install                 # types only; the plugin has no build step
npx tsc -p .                # type-check
orca plugin types .         # write Orca's typings into .orca/types (needed by tsc)
orca plugin test .          # unit tests (src/pick.test.ts)
orca plugin validate .      # check the manifest
```

Orca reloads the plugin when a file changes. A dry run does everything but type and focus:

```sh
orca plugin dev request local.send-file-path send --data '{"copied":"some text","dryRun":true}'
```
