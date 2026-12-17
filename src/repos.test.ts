// The scan of a workspace folder for Git repos, on throwaway folders, and the repo id helpers.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { findRepos, isRepoPathShape, makeRepoId, parseRepoId } from './repos'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function gitRepo(dir: string): void {
  mkdirSync(dir, { recursive: true })
  sh(dir, 'init', '-q', '-b', 'main')
  sh(dir, 'config', 'user.email', 't@example.com')
  sh(dir, 'config', 'user.name', 'T')
  writeFileSync(join(dir, 'f.txt'), 'x\n')
  sh(dir, 'add', 'f.txt')
  sh(dir, 'commit', '-q', '-m', 'init')
}

/** A `.git` folder is all the scan looks for: enough for the tests of the limits. */
function fakeRepo(dir: string): void {
  mkdirSync(join(dir, '.git'), { recursive: true })
}

async function withTemp(run: (base: string) => Promise<void>): Promise<void> {
  const base = mkdtempSync(join(tmpdir(), 'scm-repos-'))
  try {
    await run(base)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
}

test('finds the root repo, nested repos, a repo inside a repo and a linked worktree, in order', () =>
  withTemp(async (base) => {
    const root = join(base, 'ws')
    gitRepo(root)
    gitRepo(join(root, 'a'))
    gitRepo(join(root, 'a', 'inner'))
    gitRepo(join(root, 'b', 'c'))
    sh(root, 'worktree', 'add', '-q', '-b', 'topic', join(root, 'w'))
    const found = await findRepos(root)
    assert.deepEqual(found, { paths: ['', 'a', 'a/inner', 'b/c', 'w'], truncated: false })
  }))

test('leaves out hidden folders, node_modules and symlinked folders', () =>
  withTemp(async (base) => {
    const root = join(base, 'ws')
    mkdirSync(root)
    fakeRepo(join(root, '.hidden', 'r'))
    fakeRepo(join(root, 'node_modules', 'r'))
    fakeRepo(join(base, 'elsewhere', 'r'))
    fakeRepo(join(base, 'direct'))
    symlinkSync(join(base, 'elsewhere'), join(root, 'link'))
    symlinkSync(join(base, 'direct'), join(root, 'linkrepo'))
    fakeRepo(join(root, 'ok'))
    assert.deepEqual(await findRepos(root), { paths: ['ok'], truncated: false })
  }))

test('finds a repo 5 levels down and not one 6 levels down', () =>
  withTemp(async (base) => {
    fakeRepo(join(base, 'd1', 'd2', 'd3', 'd4', 'r5'))
    fakeRepo(join(base, 'e1', 'e2', 'e3', 'e4', 'e5', 'r6'))
    assert.deepEqual(await findRepos(base), { paths: ['d1/d2/d3/d4/r5'], truncated: false })
  }))

test('stops at 50 repos and says it was truncated', () =>
  withTemp(async (base) => {
    for (let i = 0; i < 51; i++) fakeRepo(join(base, `r${String(i).padStart(2, '0')}`))
    const found = await findRepos(base)
    assert.equal(found.paths.length, 50)
    assert.equal(found.truncated, true)
    assert.equal(found.paths[0], 'r00')
  }))

test('stops after the folder limit and says it was truncated', () =>
  withTemp(async (base) => {
    for (let i = 0; i < 5; i++) fakeRepo(join(base, `f${i}`, 'r'))
    const found = await findRepos(base, { maxDepth: 5, maxRepos: 50, maxFolders: 3 })
    assert.equal(found.truncated, true)
    assert.ok(found.paths.length < 5)
  }))

test('a folder that is not a repo lists only the repos inside it', () =>
  withTemp(async (base) => {
    gitRepo(join(base, 'x'))
    mkdirSync(join(base, 'plain', 'deeper'), { recursive: true })
    assert.deepEqual(await findRepos(base), { paths: ['x'], truncated: false })
  }))

test('parseRepoId matches workspace ids longest first, never at the first ::', () => {
  const ids = ['p::/a/b', 'p::/a/b::deep']
  assert.deepEqual(parseRepoId('p::/a/b', ids), { workspaceId: 'p::/a/b', path: '' })
  assert.deepEqual(parseRepoId('p::/a/b::orca-plugin', ids), { workspaceId: 'p::/a/b', path: 'orca-plugin' })
  assert.deepEqual(parseRepoId('p::/a/b::deep::x/y', ids), { workspaceId: 'p::/a/b::deep', path: 'x/y' })
  assert.equal(parseRepoId('nope::x', ids), null)
  assert.equal(parseRepoId('p::/a/b::', ids), null)
  assert.equal(parseRepoId('', ids), null)
})

test('makeRepoId names the workspace folder by the workspace id alone', () => {
  assert.equal(makeRepoId('w1', ''), 'w1')
  assert.equal(makeRepoId('w1', 'tmp/orca'), 'w1::tmp/orca')
  assert.deepEqual(parseRepoId(makeRepoId('w1', 'tmp/orca'), ['w1']), { workspaceId: 'w1', path: 'tmp/orca' })
})

test('isRepoPathShape accepts only paths a scan can list', () => {
  for (const p of ['sub', 'a/b', 'tmp/orca', 'a/b/c/d/e']) assert.equal(isRepoPathShape(p), true, p)
  for (const p of ['', '/abs', '../up', 'a/../b', './a', 'a//b', 'a/', '.hidden', 'a/.git', 'node_modules/x', 'a/b/c/d/e/f', 'a\\b', 'C:/x']) {
    assert.equal(isRepoPathShape(p), false, p)
  }
})
