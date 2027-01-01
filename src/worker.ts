// The plugin's worker. It types the active file's path, and the lines of the selected text,
// into the agent terminal, without pressing Enter. Then it focuses that terminal.
// Orca transpiles this file when it loads: no build step.
import type { OrcaWorkerApi } from 'orca/worker'
import { activeFile, findLines, mention, pickTerminal } from './pick'
import { readClipboard, readSession, readText, StateError, takeFallbackNote } from './state'

type Request = { copied?: string; dryRun?: boolean; note?: string }

export default function activate(orca: OrcaWorkerApi): void {
  const logged = async (request: Request) => {
    const started = Date.now()
    try {
      const result = await run(orca, request)
      const fallback = takeFallbackNote()
      if (fallback) orca.log(fallback)
      orca.log(`${result} (${Date.now() - started} ms${request.note ? `; selection: ${request.note}` : ''})`)
      return result
    } catch (error) {
      if (error instanceof StateError) orca.log(`failed: ${error.message} (${error.detail})`)
      else orca.log(`failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
      throw error
    }
  }
  // The palette command: lines come from the clipboard.
  orca.commands.register('sendFilePath', () => logged({}))
  // The system-wide key (Hammerspoon) calls this with the selected text: Orca's rich editor
  // keeps plugin shortcuts from firing, so the key cannot be an Orca keybinding.
  // `dryRun` does everything but type and focus; it is for timing and debugging.
  orca.panels.handle('send', (input) => {
    const { copied, dryRun, note } = (input ?? {}) as Record<string, unknown>
    return logged({
      copied: typeof copied === 'string' ? copied : undefined,
      dryRun: dryRun === true,
      note: typeof note === 'string' ? note : undefined
    })
  })
}

/** Types the mention into the agent terminal and focuses it. Returns what happened. */
async function run(orca: OrcaWorkerApi, request: Request): Promise<string> {
  const [session, { agents }] = await Promise.all([readSession(), orca.host.call('agents.list')])
  const file = session && activeFile(session)
  if (!session || !file) return 'Send File Path: no active file in this workspace.'
  const terminalId = pickTerminal(agents, session)
  if (!terminalId) return 'Send File Path: no agent terminal in this workspace.'

  // No match in the file sends the path alone.
  const [text, copied] = await Promise.all([
    readText(file.absolute),
    request.copied === undefined ? readClipboard() : request.copied
  ])
  const lines = text === null ? null : findLines(text, copied)
  const typed = mention(file.shown, lines)
  // Selected text that is not found is logged, so a wrong match rule can be fixed.
  if (!lines && copied.trim()) orca.log(`no lines for ${JSON.stringify(copied.slice(0, 400))}`)
  if (request.dryRun) return `would send ${typed}`

  // Type and focus together: focusing does not wait for the text.
  await Promise.all([
    orca.host.call('terminal.sendText', { terminalId, text: typed }),
    orca.host.call('terminal.focus', { terminalId })
  ])
  return `sent ${typed}`
}
