-- Cmd+Option+K while Orca is in front: sends the active file's path, and the lines of the
-- selected text, to the agent terminal. The work is done by the Orca plugin next to this file;
-- this file only catches the key and reads the selection.
--
-- The key lives here, not in Orca, because Orca's rich editor keeps plugin shortcuts from firing.

local ORCA = "/Applications/Orca.app/Contents/Resources/bin/orca"
local ORCA_BUNDLE = "com.stablyai.orca"
local PLUGIN = "local.send-file-path"
local MAX_BYTES = 200 * 1024 -- more selected text than this is not sent; the path still is

-- The selected text of the focused control, or nil when the app does not say.
local function selectionFromAccessibility(app)
  local ok, text = pcall(function()
    local focused = hs.axuielement.applicationElement(app):attributeValue("AXFocusedUIElement")
    return focused and focused:attributeValue("AXSelectedText")
  end)
  if ok and type(text) == "string" and text ~= "" then return text end
  return nil
end

-- The selected text by pressing Cmd+C for the user; the clipboard is put back after.
local function selectionFromCopy(app)
  local saved = hs.pasteboard.readAllData()
  local count = hs.pasteboard.changeCount()
  hs.eventtap.keyStroke({ "cmd" }, "c", 0, app)
  local deadline = hs.timer.secondsSinceEpoch() + 0.25
  while hs.pasteboard.changeCount() == count and hs.timer.secondsSinceEpoch() < deadline do
    hs.timer.usleep(10000)
  end
  if hs.pasteboard.changeCount() == count then return "" end -- nothing was copied
  local text = hs.pasteboard.getContents() or ""
  if saved then hs.pasteboard.writeAllData(saved) end
  return text
end

local function send()
  local app = hs.application.frontmostApplication()
  if not app or app:bundleID() ~= ORCA_BUNDLE then return end
  local started = hs.timer.secondsSinceEpoch()
  local text = selectionFromAccessibility(app)
  local how = text and "accessibility" or "copy"
  text = text or selectionFromCopy(app)
  if #text > MAX_BYTES then text = "" end
  -- `note` goes to the plugin's log (`orca plugin logs local.send-file-path`): how the
  -- selection was read and how long that took.
  local ms = math.floor((hs.timer.secondsSinceEpoch() - started) * 1000)
  local data = hs.json.encode({ copied = text, note = how .. " " .. ms .. " ms" })
  hs.task.new(ORCA, function(code, out, err)
    if code ~= 0 then
      -- One short line; the whole error is in the plugin's log.
      local all = (err or "") .. (out or "")
      hs.alert.show(all:match("Send File Path: [^\"\\\n]*") or "Send File Path failed. See the plugin log.", 3)
    elseif not out:find("sent @", 1, true) then
      hs.alert.show(out:match("Send File Path: [^\"\\]*") or "Send File Path: nothing sent", 3)
    end
  end, { "plugin", "dev", "request", PLUGIN, "send", "--data", data, "--json" }):start()
end

-- Globals, so Lua's garbage collector does not remove the key and the watcher.
sendFilePathKey = hs.hotkey.new({ "cmd", "alt" }, "k", send)

local function sync()
  local app = hs.application.frontmostApplication()
  if app and app:bundleID() == ORCA_BUNDLE then
    sendFilePathKey:enable()
  else
    sendFilePathKey:disable() -- other apps keep their own Cmd+Option+K
  end
end

sendFilePathWatcher = hs.application.watcher.new(function(_, event)
  if event == hs.application.watcher.activated or event == hs.application.watcher.deactivated then
    sync()
  end
end)
sendFilePathWatcher:start()
sync()
