// Pure helpers for Reflog parsing and Interactive Rebase todo/reword plan generation.
import { assertSafeHash } from './history'
import { coded } from './git'

export const REFLOG_FORMAT = '%H%x1f%h%x1f%gd%x1f%gs%x1f%ct%x1e'

export interface ReflogEntry {
  hash: string
  short: string
  selector: string
  action: string
  subject: string
  timestamp: number
}

/** Parses `git reflog --format=<REFLOG_FORMAT>` output. */
export function parseReflog(raw: string): ReflogEntry[] {
  const out: ReflogEntry[] = []
  for (const rec of raw.split('\x1e')) {
    const trimmed = rec.replace(/^\n+/, '')
    if (!trimmed) continue
    const [hash = '', short = '', selector = '', full = '', ts = '0'] = trimmed.split('\x1f')
    if (!/^[0-9a-f]{7,40}$/i.test(hash)) continue
    const colon = full.indexOf(':')
    const action = colon > 0 ? full.slice(0, colon).trim() : 'reflog'
    const subject = colon > 0 ? full.slice(colon + 1).trim() : full.trim()
    out.push({
      hash,
      short: short || hash.slice(0, 7),
      selector,
      action,
      subject,
      timestamp: Number(ts) || 0
    })
  }
  return out
}

export type RebaseAction = 'pick' | 'reword' | 'squash' | 'fixup' | 'drop'

export interface RebasePlanEntry {
  hash: string
  action: RebaseAction
  message?: string
}

const ALLOWED_ACTIONS = new Set<RebaseAction>(['pick', 'reword', 'squash', 'fixup', 'drop'])

/**
 * Validates an interactive rebase plan against the actual commit hashes in `base..HEAD`
 * (oldest first) and builds the `git-rebase-todo` file plus ordered reword messages.
 */
export function buildRebaseTodo(
  entries: RebasePlanEntry[],
  expectedHashes: string[]
): { todo: string; rewordMessages: string[] } {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw coded('invalid_params', 'Rebase plan cannot be empty.')
  }
  const expected = new Set(expectedHashes.map((h) => h.toLowerCase()))
  const seen = new Set<string>()
  const lines: string[] = []
  const rewordMessages: string[] = []
  let hasKeptParent = false

  for (const entry of entries) {
    if (!entry || typeof entry.hash !== 'string') throw coded('invalid_params', 'Invalid commit in rebase plan.')
    assertSafeHash(entry.hash)
    const lower = entry.hash.toLowerCase()
    if (!expected.has(lower)) {
      throw coded('conflict', 'Commit history changed since the rebase plan opened. Refresh and try again.')
    }
    if (seen.has(lower)) throw coded('invalid_params', `Duplicate commit ${entry.hash.slice(0, 7)} in rebase plan.`)
    seen.add(lower)

    if (!ALLOWED_ACTIONS.has(entry.action)) {
      throw coded('invalid_params', `Unsupported rebase action: ${String(entry.action)}`)
    }
    if ((entry.action === 'squash' || entry.action === 'fixup') && !hasKeptParent) {
      throw coded('invalid_params', 'The first kept commit cannot be squashed or fixed up.')
    }
    if (entry.action === 'reword') {
      const msg = typeof entry.message === 'string' ? entry.message.trim() : ''
      if (!msg) throw coded('invalid_params', `Enter a new commit message for rewording ${entry.hash.slice(0, 7)}.`)
      rewordMessages.push(msg)
    }
    if (entry.action !== 'drop') hasKeptParent = true
    lines.push(`${entry.action} ${lower}`)
  }

  if (seen.size !== expected.size) {
    throw coded('conflict', 'Rebase plan does not match the current commits. Refresh and try again.')
  }
  return { todo: lines.join('\n') + '\n', rewordMessages }
}
