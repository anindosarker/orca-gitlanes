// The Git repos of a workspace folder, and the repo ids that name them. No Orca API here, so tests run it on
// throwaway folders.
import { execFile } from 'node:child_process'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'

export interface RepoLimits {
  /** How many folders below the workspace folder a repo can be. */
  readonly maxDepth: number
  /** The most repos listed, the workspace folder's own included. */
  readonly maxRepos: number
  /** The most folders read before the scan gives up. */
  readonly maxFolders: number
}

const REPO_LIMITS: RepoLimits = { maxDepth: 5, maxRepos: 50, maxFolders: 3000 }

export interface FoundRepos {
  /** Relative to the scanned folder, with `/`; `''` for the folder itself. The folder first, then by path. */
  readonly paths: string[]
  /** True when a limit stopped the scan, so some repos may be missing. */
  readonly truncated: boolean
}

/** True when `dir` is inside a Git work tree (as `git rev-parse` sees it). */
function insideWorkTree(dir: string): Promise<boolean> {
  return new Promise((done) => {
    execFile(
      'git',
      ['rev-parse', '--is-inside-work-tree'],
      { cwd: dir, timeout: 10_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' } },
      (error, stdout) => done(!error && stdout.trim() === 'true')
    )
  })
}

/** A `.git` entry: a folder, or a file for a linked worktree or a submodule. Never a link. */
async function hasDotGit(dir: string): Promise<boolean> {
  try {
    const st = await lstat(join(dir, '.git'))
    return st.isDirectory() || st.isFile()
  } catch {
    return false
  }
}

/** Orders by path segment, so `a/inner` stays right after `a`. */
function comparePaths(a: string, b: string): number {
  const x = a.split('/')
  const y = b.split('/')
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  }
  return x.length - y.length
}

/**
 * Finds the Git repos of `root`: `root` itself when it is inside a Git work tree, then each folder with a `.git`
 * entry up to `maxDepth` folders down, going on inside a repo it found. Leaves out folders whose name starts with
 * `.`, `node_modules` and symlinked folders. Shallow folders are read first, so a limit drops the deepest repos.
 */
export async function findRepos(root: string, limits: RepoLimits = REPO_LIMITS): Promise<FoundRepos> {
  const found: string[] = []
  let truncated = false
  if (await insideWorkTree(root)) found.push('')
  let read = 0
  let level: string[] = ['']
  for (let depth = 1; depth <= limits.maxDepth && level.length > 0 && !truncated; depth++) {
    const next: string[] = []
    for (const rel of level) {
      if (read >= limits.maxFolders) {
        truncated = true
        break
      }
      read++
      let entries
      try {
        entries = await readdir(rel ? join(root, rel) : root, { withFileTypes: true })
      } catch {
        continue
      }
      // Dirent types come from lstat, so a symlinked folder is never a directory here.
      const dirs = entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
        .map((e) => (rel ? `${rel}/${e.name}` : e.name))
        .sort(comparePaths)
      for (const child of dirs) {
        if (await hasDotGit(join(root, child))) {
          if (found.length >= limits.maxRepos) {
            truncated = true
            break
          }
          found.push(child)
        }
        next.push(child)
      }
      if (truncated) break
    }
    level = next
  }
  const [first, ...rest] = found
  const paths = first === '' ? ['', ...rest.sort(comparePaths)] : found.sort(comparePaths)
  return { paths, truncated }
}

/** The id of a repo: the workspace id for the workspace folder, `<workspaceId>::<path>` for a nested repo. */
export function makeRepoId(workspaceId: string, path: string): string {
  return path ? `${workspaceId}::${path}` : workspaceId
}

/**
 * True when `path` has the shape of a path the scan can list: relative, with `/`, at most `maxDepth` segments, and no
 * segment that is empty, starts with `.` or is `node_modules`. A path that fails this can never be in a scan.
 */
export function isRepoPathShape(path: string): boolean {
  if (typeof path !== 'string' || path === '' || path.includes('\\') || /^[A-Za-z]:/.test(path)) return false
  const segments = path.split('/')
  return (
    segments.length <= REPO_LIMITS.maxDepth &&
    segments.every((s) => s !== '' && !s.startsWith('.') && s !== 'node_modules')
  )
}

/**
 * Splits a repo id into its workspace id and the repo's relative path (`''` for the workspace folder). Matched
 * against the known workspace ids, longest first, because a workspace id can hold `::` itself. Null when no
 * workspace id fits. The path is not checked here: the worker accepts it only when a scan found it.
 */
export function parseRepoId(id: string, workspaceIds: readonly string[]): { workspaceId: string; path: string } | null {
  if (typeof id !== 'string' || id === '') return null
  if (workspaceIds.includes(id)) return { workspaceId: id, path: '' }
  const byLength = [...workspaceIds].sort((a, b) => b.length - a.length)
  for (const ws of byLength) {
    const prefix = `${ws}::`
    if (ws && id.startsWith(prefix) && id.length > prefix.length) return { workspaceId: ws, path: id.slice(prefix.length) }
  }
  return null
}
