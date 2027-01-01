// Reads Orca's own saved state. This is not a plugin API: Orca may change it in any release.
/// <reference types="node" />
import { execFile } from 'node:child_process'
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

function query(sql: string): Promise<{ part_key: string; payload: string }[]> {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/sqlite3', ['-readonly', '-json', DB, sql], (error, stdout) => {
      if (error) return reject(error)
      resolve(stdout.trim() ? JSON.parse(stdout) : [])
    })
  })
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
