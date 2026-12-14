// Tests for P0/P1 GitLens features: conflict parser/resolver, reflog, restoreFileAt, diff context, selective stash, filtered log, and interactive rebase.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { parseConflictBlocks, resolveConflictBlock } from './conflicts'
import { buildRebaseTodo, parseReflog } from './rebase'
import * as main from './worker'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function makeRepo(): { root: string; dir: string; hashes: string[] } {
  const root = mkdtempSync(join(tmpdir(), 'scm-p0p1-'))
  const dir = join(root, 'repo')
  sh(root, 'init', '-q', '-b', 'main', dir)
  sh(dir, 'config', 'user.email', 't@example.com')
  sh(dir, 'config', 'user.name', 'T')
  const hashes: string[] = []
  writeFileSync(join(dir, 'big.ts'), Array.from({ length: 30 }, (_, i) => `export const v${i + 1} = ${i + 1}`).join('\n') + '\n')
  writeFileSync(join(dir, 'a.txt'), 'v1\n')
  writeFileSync(join(dir, 'b.txt'), 'b1\n')
  sh(dir, 'add', '.')
  sh(dir, 'commit', '-q', '-m', 'c1: init')
  hashes.push(sh(dir, 'rev-parse', 'HEAD').trim())

  writeFileSync(join(dir, 'a.txt'), 'v2\n')
  sh(dir, 'add', 'a.txt')
  sh(dir, 'commit', '-q', '-m', 'c2: update a')
  hashes.push(sh(dir, 'rev-parse', 'HEAD').trim())

  writeFileSync(join(dir, 'b.txt'), 'b2\n')
  sh(dir, 'add', 'b.txt')
  sh(dir, 'commit', '-q', '-m', 'c3: update b')
  hashes.push(sh(dir, 'rev-parse', 'HEAD').trim())

  return { root, dir, hashes }
}

const mount = (dir: string) => {
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [{ id: 'w1', path: dir, kind: 'worktree', name: 'repo', branch: 'main', hostId: null }], truncated: false },
      'editor.open': { opened: true }
    }
  })
  return mountWorker(main, { host }).then((worker) => ({ worker, host }))
}

test('parses and resolves 2-way and diff3 conflict blocks cleanly', () => {
  const lines = [
    'top',
    '<<<<<<< HEAD',
    'ours 1',
    '||||||| base',
    'ancestor',
    '=======',
    'theirs 1',
    '>>>>>>> feature',
    'mid',
    '<<<<<<< HEAD',
    'ours 2',
    '=======',
    'theirs 2',
    '>>>>>>> feature',
    'bot'
  ]
  const blocks = parseConflictBlocks(lines)
  assert.equal(blocks.length, 2)
  assert.deepEqual(blocks[0].ours, ['ours 1'])
  assert.deepEqual(blocks[0].base, ['ancestor'])
  assert.deepEqual(blocks[0].theirs, ['theirs 1'])

  assert.deepEqual(resolveConflictBlock(lines, 0, 'ours')?.slice(0, 4), ['top', 'ours 1', 'mid', '<<<<<<< HEAD'])
  assert.deepEqual(resolveConflictBlock(lines, 0, 'theirs')?.slice(0, 3), ['top', 'theirs 1', 'mid'])
  assert.deepEqual(resolveConflictBlock(lines, 0, 'both')?.slice(0, 4), ['top', 'ours 1', 'theirs 1', 'mid'])
  assert.equal(resolveConflictBlock(lines, 5, 'ours'), null)
})

test('parses reflog and validates interactive rebase todo plans', () => {
  const raw = 'a'.repeat(40) + '\x1faaaaaaa\x1fHEAD@{0}\x1fcommit: fix bug\x1f1700000000\x1e\n'
  const entries = parseReflog(raw)
  assert.equal(entries.length, 1)
  assert.deepEqual([entries[0].selector, entries[0].action, entries[0].subject], ['HEAD@{0}', 'commit', 'fix bug'])

  const h1 = '1'.repeat(40), h2 = '2'.repeat(40)
  const plan = buildRebaseTodo([
    { hash: h1, action: 'reword', message: 'better title' },
    { hash: h2, action: 'fixup' }
  ], [h1, h2])
  assert.equal(plan.todo, `reword ${h1}\nfixup ${h2}\n`)
  assert.deepEqual(plan.rewordMessages, ['better title'])

  assert.throws(() => buildRebaseTodo([{ hash: h1, action: 'squash' }, { hash: h2, action: 'pick' }], [h1, h2]), /first kept commit/)
  assert.throws(() => buildRebaseTodo([{ hash: h1, action: 'reword', message: '   ' }, { hash: h2, action: 'pick' }], [h1, h2]), /new commit message/)
  assert.throws(() => buildRebaseTodo([{ hash: h1, action: 'pick' }], [h1, h2]), /does not match/)
})

test('supports diff context expansion, selective path stash, restoreFileAt, reflog, ref-filtered log, and interactive rebase', async () => {
  const { root, dir, hashes } = makeRepo()
  try {
    const { worker, host } = await mount(dir)

    // 1. Diff context expansion returns more unchanged lines around a change.
    const big = readFileSync(join(dir, 'big.ts'), 'utf8').replace('v15 = 15', 'v15 = 999')
    writeFileSync(join(dir, 'big.ts'), big)
    const dDefault = await worker.request('scm.diff', { workspaceId: 'w1', path: 'big.ts', staged: false })
    const dWide = await worker.request('scm.diff', { workspaceId: 'w1', path: 'big.ts', staged: false, context: 20 })
    assert.ok(dWide.text.split('\n').length > dDefault.text.split('\n').length + 10)

    // 2. Selective path stash stashes only chosen files.
    writeFileSync(join(dir, 'a.txt'), 'dirty a\n')
    await worker.request('scm.stashPush', { workspaceId: 'w1', message: 'only big', mode: 'untracked', paths: ['big.ts'] })
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'dirty a\n')
    assert.ok(readFileSync(join(dir, 'big.ts'), 'utf8').includes('v15 = 15'))

    // 3. restoreFileAt restores a file to an earlier commit in the working tree.
    await worker.request('scm.restoreFileAt', { workspaceId: 'w1', hash: hashes[0], path: 'a.txt' })
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'v1\n')
    sh(dir, 'restore', '--', 'a.txt')

    // 4. Reflog returns recent HEAD movements.
    const rl = await worker.request('scm.reflog', { workspaceId: 'w1', limit: 10 })
    assert.ok(rl.entries.length >= 3)
    assert.equal(rl.entries[0].selector, 'HEAD@{0}')

    // 5. Log supports explicit ref filtering.
    sh(dir, 'branch', 'old-snap', hashes[0])
    const filtered = await worker.request('scm.log', { workspaceId: 'w1', limit: 20, skip: 0, refs: ['old-snap'] })
    assert.equal(filtered.commits.length, 1)
    assert.equal(filtered.commits[0].hash, hashes[0])

    // 6. Visual Interactive Rebase: open stub, list commits, reorder + reword + fixup on a real repo!
    await worker.request('scm.rebaseOpen', { workspaceId: 'w1', base: hashes[0] })
    assert.ok((host.callsOf('editor.open') as { path: string }[]).some((c) => c.path.includes('Interactive Rebase')))
    const rc = await worker.request('scm.rebaseCommits', { workspaceId: 'w1', base: hashes[0] })
    assert.equal(rc.commits.length, 2)
    assert.equal(rc.commits[0].hash, hashes[1])
    assert.equal(rc.commits[1].hash, hashes[2])

    const rb = await worker.request('scm.interactiveRebase', {
      workspaceId: 'w1',
      base: hashes[0],
      entries: [
        { hash: hashes[2], action: 'reword', message: 'c3: reworded first' },
        { hash: hashes[1], action: 'fixup' }
      ]
    })
    assert.equal(rb.conflicts, false)
    const logAfter = sh(dir, 'log', '--format=%s', `${hashes[0]}..HEAD`).trim().split('\n')
    assert.deepEqual(logAfter, ['c3: reworded first'])
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'v2\n')
    assert.equal(readFileSync(join(dir, 'b.txt'), 'utf8'), 'b2\n')

    await worker.deactivate()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
