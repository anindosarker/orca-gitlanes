// Working-tree file read/write RPCs for inline auto-save editing: safety boundaries, CRLF, concurrency, and read-only enforcement.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function makeRepo(): { root: string; dir: string } {
  const root = mkdtempSync(join(tmpdir(), 'scm-edit-'))
  const dir = join(root, 'repo')
  sh(root, 'init', '-q', '-b', 'main', dir)
  sh(dir, 'config', 'user.email', 't@example.com')
  sh(dir, 'config', 'user.name', 'T')
  writeFileSync(join(dir, 'a.ts'), 'const x = 1\nconst y = 2\n')
  writeFileSync(join(dir, 'win.txt'), 'line1\r\nline2\r\n')
  writeFileSync(join(dir, 'bin.dat'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))
  sh(dir, 'add', '.')
  sh(dir, 'commit', '-q', '-m', 'init')
  return { root, dir }
}

const mount = (dir: string) => {
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [{ id: 'w1', path: dir, kind: 'worktree', name: 'repo', branch: 'main', hostId: null }], truncated: false }
    }
  })
  return mountWorker(main, { host }).then((worker) => ({ worker, host }))
}

test('reads and writes working-tree text files with LF/CRLF preservation and optimistic hash guard', async () => {
  const { root, dir } = makeRepo()
  try {
    const { worker } = await mount(dir)

    // Modify working-tree file and read/write through RPC.
    writeFileSync(join(dir, 'a.ts'), 'const x = 10\nconst y = 2\n')
    const r1 = await worker.request('scm.readFile', { workspaceId: 'w1', path: 'a.ts', staged: false })
    assert.equal(r1.editable, true)
    assert.equal(r1.eol, '\n')
    assert.equal(r1.text, 'const x = 10\nconst y = 2\n')
    assert.ok(r1.hash && r1.hash.length === 64)

    const w1 = await worker.request('scm.writeFile', {
      workspaceId: 'w1', path: 'a.ts', text: 'const x = 42\nconst y = 2\n', eol: r1.eol, expectedHash: r1.hash, staged: false
    })
    assert.equal(w1.saved, true)
    assert.notEqual(w1.hash, r1.hash)
    assert.equal(readFileSync(join(dir, 'a.ts'), 'utf8'), 'const x = 42\nconst y = 2\n')

    // Stale expectedHash must be rejected as conflict and never overwrite external changes.
    await assert.rejects(
      worker.request('scm.writeFile', {
        workspaceId: 'w1', path: 'a.ts', text: 'stale overwrite\n', eol: '\n', expectedHash: r1.hash, staged: false
      }),
      /changed on disk/
    )
    assert.equal(readFileSync(join(dir, 'a.ts'), 'utf8'), 'const x = 42\nconst y = 2\n')

    // CRLF file normalizes to LF on read and restores CRLF on write.
    const rw = await worker.request('scm.readFile', { workspaceId: 'w1', path: 'win.txt' })
    assert.equal(rw.editable, true)
    assert.equal(rw.eol, '\r\n')
    assert.equal(rw.text, 'line1\nline2\n')
    await worker.request('scm.writeFile', {
      workspaceId: 'w1', path: 'win.txt', text: 'line1\nline2 edited\n', eol: rw.eol, expectedHash: rw.hash
    })
    assert.equal(readFileSync(join(dir, 'win.txt'), 'utf8'), 'line1\r\nline2 edited\r\n')

    // Empty untracked file is editable and can be written.
    writeFileSync(join(dir, 'empty.txt'), '')
    const re = await worker.request('scm.readFile', { workspaceId: 'w1', path: 'empty.txt' })
    assert.equal(re.editable, true)
    assert.equal(re.text, '')
    await worker.request('scm.writeFile', {
      workspaceId: 'w1', path: 'empty.txt', text: 'hello\n', eol: '\n', expectedHash: re.hash
    })
    assert.equal(readFileSync(join(dir, 'empty.txt'), 'utf8'), 'hello\n')

    await worker.deactivate()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('refuses staged views, binaries, missing files, .git paths, and symlink escapes', async () => {
  const { root, dir } = makeRepo()
  try {
    const outside = join(root, 'secret.txt')
    writeFileSync(outside, 'untouched')
    symlinkSync(outside, join(dir, 'link.txt'))
    const outsideDir = join(root, 'extdir')
    mkdirSync(outsideDir)
    writeFileSync(join(outsideDir, 'nested.txt'), 'untouched')
    symlinkSync(outsideDir, join(dir, 'extlink'))

    const { worker } = await mount(dir)

    // Staged views are strictly read-only.
    const stagedRead = await worker.request('scm.readFile', { workspaceId: 'w1', path: 'a.ts', staged: true })
    assert.deepEqual(stagedRead, { editable: false, reason: 'read_only' })
    await assert.rejects(
      worker.request('scm.writeFile', { workspaceId: 'w1', path: 'a.ts', text: 'nope', staged: true }),
      /read-only/
    )

    // Binary, missing, symlink, and symlinked-dir files cannot be read for edit or written.
    assert.deepEqual(await worker.request('scm.readFile', { workspaceId: 'w1', path: 'bin.dat' }), { editable: false, reason: 'binary' })
    assert.deepEqual(await worker.request('scm.readFile', { workspaceId: 'w1', path: 'nope.ts' }), { editable: false, reason: 'missing' })
    assert.deepEqual(await worker.request('scm.readFile', { workspaceId: 'w1', path: 'link.txt' }), { editable: false, reason: 'symlink' })
    assert.deepEqual(await worker.request('scm.readFile', { workspaceId: 'w1', path: 'extlink/nested.txt' }), { editable: false, reason: 'symlink' })

    await assert.rejects(worker.request('scm.writeFile', { workspaceId: 'w1', path: 'bin.dat', text: 'x' }))
    await assert.rejects(worker.request('scm.writeFile', { workspaceId: 'w1', path: 'link.txt', text: 'x' }))
    await assert.rejects(worker.request('scm.writeFile', { workspaceId: 'w1', path: 'extlink/nested.txt', text: 'x' }))
    await assert.rejects(worker.request('scm.writeFile', { workspaceId: 'w1', path: '.git/config', text: 'x' }))
    await assert.rejects(worker.request('scm.writeFile', { workspaceId: 'w1', path: '../secret.txt', text: 'x' }))
    assert.equal(readFileSync(outside, 'utf8'), 'untouched')
    assert.equal(readFileSync(join(outsideDir, 'nested.txt'), 'utf8'), 'untouched')

    await worker.deactivate()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
