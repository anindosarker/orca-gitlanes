// Pure helpers for history and stashes: the `git log` / `git stash list` formats and their parsers.
import type { ScmCommit, ScmRefKind, ScmStash } from 'orca'
import { coded } from './git'

const FIELD = '\x1f'
const RECORD = '\x1e'

/**
 * Pass to `git log --format=` with `--decorate=full`; `parseLog` reads exactly this shape. The full ref names
 * (`refs/heads/`, `refs/remotes/`, `refs/tags/`) give the kind of each label; `parseLog` turns them back into the
 * texts of `--decorate=short`.
 */
export const LOG_FORMAT = ['%H', '%h', '%an', '%ar', '%D', '%P', '%s'].join('%x1f') + '%x1e'
/** Pass to `git stash list --format=`; `parseStashes` reads exactly this shape. */
export const STASH_FORMAT = ['%gd', '%gs', '%cr', '%H'].join('%x1f') + '%x1e'

/** One label of `%D` under `--decorate=full`: its text as `--decorate=short` prints it, and its kind. */
export function readLabel(full: string): { text: string; kind: ScmRefKind } {
  if (full === 'HEAD') return { text: full, kind: 'head' }
  if (full.startsWith('HEAD -> ')) {
    const target = full.slice('HEAD -> '.length)
    return { text: 'HEAD -> ' + target.replace(/^refs\/heads\//, ''), kind: 'head' }
  }
  if (full.startsWith('tag: refs/tags/')) return { text: 'tag: ' + full.slice('tag: refs/tags/'.length), kind: 'tag' }
  if (full.startsWith('refs/heads/')) return { text: full.slice('refs/heads/'.length), kind: 'local' }
  if (full.startsWith('refs/remotes/')) return { text: full.slice('refs/remotes/'.length), kind: 'remote' }
  if (full.startsWith('refs/tags/')) return { text: full.slice('refs/tags/'.length), kind: 'tag' }
  // `refs/stash`, `grafted`, `replaced` and any other ref: Git prints these the same in both modes.
  return { text: full, kind: 'other' }
}

export function parseLog(raw: string): ScmCommit[] {
  return raw
    .split(RECORD)
    .map((record) => record.replace(/^\n/, ''))
    .filter((record) => record !== '')
    .map((record) => {
      const [hash, short, author, date, refs, parents, subject] = record.split(FIELD)
      const labels = (refs ? refs.split(', ').filter(Boolean) : []).map(readLabel)
      return {
        hash,
        short,
        author,
        date,
        subject,
        refs: labels.map((l) => l.text),
        refKinds: labels.map((l) => l.kind),
        parents: parents ? parents.split(' ') : []
      }
    })
}

export function parseStashes(raw: string): ScmStash[] {
  return raw
    .split(RECORD)
    .map((record) => record.replace(/^\n/, ''))
    .filter((record) => record !== '')
    .map((record) => {
      const [ref, subject, date, hash] = record.split(FIELD)
      // `ref` is `stash@{3}`; `subject` is `On main: my note` or `WIP on main: abc1234 msg`.
      const index = Number(/\{(\d+)\}/.exec(ref)?.[1] ?? 0)
      // Git writes `On <branch>: ` or `WIP on <branch>: <sha> ` in front; a colon inside the message itself is the user's.
      const prefix = /^(?:WIP on|On) [^:]*: /.exec(subject)
      return { index, message: prefix ? subject.slice(prefix[0].length) : subject, date, hash: hash ?? '' }
    })
}

/** A commit id typed by the panel; hex only, so it can never be read as an option. */
export function assertSafeHash(hash: string): void {
  if (typeof hash !== 'string' || !/^[0-9a-f]{7,40}$/i.test(hash)) {
    throw coded('invalid_params', `Invalid commit id: ${String(hash)}`)
  }
}

export function assertStashIndex(index: number): void {
  if (!Number.isInteger(index) || index < 0 || index > 10_000) {
    throw coded('invalid_params', `Invalid stash index: ${String(index)}`)
  }
}
