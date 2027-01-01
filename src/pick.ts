// Pure rules: which path and lines to send, and which agent terminal gets it.
import type { Session } from './state'

export type Agent = { terminalId: string | null; title: string | null }

export type ActiveFile = { absolute: string; shown: string }

/** The active file: where it is on disk, and its path as the agent should see it. */
export function activeFile(session: Session): ActiveFile | null {
  const id = session.activeFileId
  if (!id) return null
  // Newer Orca: "editor:<workspace>:<host>:<path>", each part URL-encoded. Older: the path.
  const absolute = id.startsWith('editor:') ? decodeURIComponent(id.split(':').at(-1) ?? '') : id
  if (!absolute) return null
  const open = session.openFiles.find((file) => file.filePath === absolute)
  if (open?.relativePath) return { absolute, shown: open.relativePath }
  // A workspace id is "<repo>::<folder>".
  const folder = session.worktreeId.split('::')[1]
  if (folder && absolute.startsWith(`${folder}/`)) {
    return { absolute, shown: absolute.slice(folder.length + 1) }
  }
  return { absolute, shown: absolute }
}

export type Lines = { first: number; last: number }

const unix = (value: string) => value.replaceAll('\r\n', '\n')
const breaks = (value: string) => value.split('\n').length - 1

/** The lines of `text` that `copied` covers (its first match), or null when it is not there. */
export function findLines(text: string, copied: string): Lines | null {
  const [file, wanted] = [unix(text), unix(copied)]
  return findExact(file, wanted) ?? findRendered(file, wanted, bare) ?? findRendered(file, wanted, words)
}

/** Text copied from the source view: the same characters as the file. */
function findExact(text: string, copied: string): Lines | null {
  // A selection of whole lines often carries the line break before or after it.
  const wanted = copied.replace(/^\n+|\n+$/g, '')
  if (!wanted.trim()) return null
  const at = text.indexOf(wanted)
  if (at < 0) return null
  const first = breaks(text.slice(0, at)) + 1
  return { first, last: first + breaks(wanted) }
}

/** A line without its Markdown marks and without spaces, as the rich editor shows its text. */
function bare(line: string): string {
  if (/^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(line)) return '' // a table's |---|---| row
  return line
    .replace(/^\s*(>\s*)*/, '') // quote
    .replace(/^(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)](\s+|$))/, '') // heading, list item
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // link, image
    .replace(/[*_~`|\\]/g, '') // bold, italic, strike, code, table cell
    // What only the rich editor adds: list bullets, and marks that stand for a non-text object.
    .replace(/[•◦▪‣·\uFFFC\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, '')
}

/**
 * A line as its letters only. A selection over several numbered list items comes from the rich
 * editor as one line, with the numbers inside it: "See 4.2. The unlock". A number there cannot
 * be told from text, so this rule drops every digit and every mark, on both sides.
 */
function words(line: string): string {
  return bare(line).replace(/[^\p{L}]/gu, '')
}

/** Text copied from the rich editor: compare with `strip` on both sides, so marks and line wraps do not matter. */
function findRendered(text: string, copied: string, strip: (line: string) => string): Lines | null {
  const wanted = copied.split('\n').map(strip).join('')
  if (!wanted) return null
  let letters = ''
  const lineOf: number[] = [] // lineOf[i]: the 1-based line of letters[i]
  text.split('\n').forEach((line, index) => {
    const part = strip(line)
    letters += part
    for (let i = 0; i < part.length; i++) lineOf.push(index + 1)
  })
  const at = letters.indexOf(wanted)
  if (at < 0) return null
  return { first: lineOf[at], last: lineOf[at + wanted.length - 1] }
}

/** What is typed: a Claude Code file mention, as `@spec/roads.md#L18-24 `. */
export function mention(path: string, lines?: Lines | null): string {
  const file = /\s/.test(path) ? `@"${path}"` : `@${path}`
  if (!lines) return `${file} `
  const range = lines.first === lines.last ? `${lines.first}` : `${lines.first}-${lines.last}`
  return `${file}#L${range} `
}

/** The agent terminal whose tab was focused last; the first one when Orca saved no focus time. */
export function pickTerminal(agents: Agent[], session: Session): string | null {
  const withTerminal = agents.filter((agent) => agent.terminalId)
  const focusedAt = (agent: Agent) =>
    Math.max(
      0,
      ...session.tabs
        .filter((tab) => tab.contentType === 'terminal' && tab.label === agent.title)
        .map((tab) => tab.lastFocusedAt ?? 0)
    )
  let best: Agent | null = null
  for (const agent of withTerminal) {
    if (!best || focusedAt(agent) > focusedAt(best)) best = agent
  }
  return best?.terminalId ?? null
}
