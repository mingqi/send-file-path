// Reads Orca's own saved state. This is not a plugin API: Orca may change it in any release.
/// <reference types="node" />
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DB = join(
  homedir(),
  'Library/Application Support/orca/profiles/local-default/profile-state.db'
)

export type Tab = { contentType?: string; label?: string; lastFocusedAt?: number }
export type OpenFile = { filePath?: string; relativePath?: string }
export type Session = {
  worktreeId: string
  activeFileId: string | null
  openFiles: OpenFile[]
  tabs: Tab[]
}

type Row = { part_key: string; payload: string }

function sqlite(file: string, sql: string): Promise<Row[]> {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/sqlite3', ['-readonly', '-json', file, sql], (error, stdout) => {
      if (error) return reject(error)
      resolve(stdout.trim() ? JSON.parse(stdout) : [])
    })
  })
}

/** Thrown when Orca's saved state cannot be read. `message` is short: it is shown to the user. */
export class StateError extends Error {
  constructor(readonly detail: string) {
    super("Send File Path: could not read Orca's state, try again")
  }
}

// Orca's database is in WAL mode. A read-only open needs the `-shm` file, and fails with
// "unable to open database file" in the moments when Orca has removed it. Then everything is
// in the main file, and an `immutable` open reads it with no `-shm`. One more read, no waiting.
async function query(sql: string): Promise<Row[]> {
  try {
    return await sqlite(DB, sql)
  } catch (first) {
    const line = (e: unknown) => String(e instanceof Error ? e.message : e).trim().split('\n').pop()
    const there = (suffix: string) => `${suffix} ${existsSync(DB + suffix) ? 'is there' : 'is missing'}`
    const files = `${there('-wal')}, ${there('-shm')}`
    try {
      const rows = await sqlite(`file:${encodeURI(DB)}?immutable=1`, sql)
      // With a `-wal` there, this read can be older than what Orca shows.
      fallbackNote = `state read as immutable after "${line(first)}"; ${files}`
      return rows
    } catch (second) {
      throw new StateError(`read-only: ${line(first)}; immutable: ${line(second)}; ${files}`)
    }
  }
}

let fallbackNote: string | null = null

/** What the last immutable read found, once; null when the normal read worked. For the log. */
export function takeFallbackNote(): string | null {
  const note = fallbackNote
  fallbackNote = null
  return note
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`

/** The focused workspace's saved tabs and files, or null when Orca saved none. */
export async function readSession(): Promise<Session | null> {
  // One read: the focused workspace's id, and the three parts saved under that id.
  const parts = "profile_state_document_parts where domain='workspaceSession'"
  const focused = `select json_extract(payload, '$') from ${parts} and part_key=${quote('["activeWorktreeId"]')}`
  const names = ['activeFileIdByWorktree', 'openFilesByWorktree', 'unifiedTabs']
  const wanted = names.map((name) => `json_array(${quote(name)}, (${focused}))`).join(',')
  const rows = await query(
    `select part_key, payload from ${parts} and (part_key=${quote('["activeWorktreeId"]')} or part_key in (${wanted}))`
  )
  const part = (name: string): unknown => {
    const row = rows.find((r) => JSON.parse(r.part_key)[0] === name)
    return row ? JSON.parse(row.payload) : null
  }
  const worktreeId = part('activeWorktreeId')
  if (typeof worktreeId !== 'string') return null
  const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])
  const activeFileId = part('activeFileIdByWorktree')
  return {
    worktreeId,
    activeFileId: typeof activeFileId === 'string' ? activeFileId : null,
    openFiles: list<OpenFile>(part('openFilesByWorktree')),
    tabs: list<Tab>(part('unifiedTabs'))
  }
}

const LIMIT = 1024 * 1024

/** The clipboard's text; empty when it has none, is too large or cannot be read. */
export function readClipboard(): Promise<string> {
  return new Promise((resolve) => {
    execFile('/usr/bin/pbpaste', [], { maxBuffer: LIMIT }, (error, stdout) => {
      resolve(error ? '' : stdout)
    })
  })
}

/** A file's text; null when it cannot be read. */
export async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}
