// Runs the worker against a real throwaway Git repository, answering workspace.list with its path.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { layoutGraph } from './graph'
import * as main from './worker'

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' })
}

test('stage, diff, commit, unstage and discard against a real repo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scm-test-'))
  try {
    sh(dir, 'init', '-q', '-b', 'main')
    sh(dir, 'config', 'user.email', 't@example.com')
    sh(dir, 'config', 'user.name', 'T')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    sh(dir, 'add', 'a.txt')
    sh(dir, 'commit', '-q', '-m', 'init')

    const host = mockHost({
      results: {
        'workspace.list': {
          workspaces: [{ id: 'w1', kind: 'worktree', name: 'x', path: dir, branch: 'main', hostId: null }],
          truncated: false
        }
      }
    })
    const worker = await mountWorker(main, { host })

    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n')
    writeFileSync(join(dir, 'new.txt'), 'hello\n')
    let status = await worker.request('scm.status', { workspaceId: 'w1' })
    assert.deepEqual(status.changes.map((e) => `${e.letter}:${e.path}`), ['M:a.txt', 'U:new.txt'])

    const diff = await worker.request('scm.diff', { workspaceId: 'w1', path: 'new.txt', staged: false })
    assert.ok(diff.text.includes('+hello'))

    status = await worker.request('scm.stage', { workspaceId: 'w1', paths: ['a.txt'] })
    assert.deepEqual(status.staged.map((e) => e.path), ['a.txt'])

    status = await worker.request('scm.commit', { workspaceId: 'w1', message: 'add two', amend: false })
    assert.deepEqual(status.staged, [])
    assert.equal(sh(dir, 'log', '-1', '--format=%s').trim(), 'add two')

    status = await worker.request('scm.discard', { workspaceId: 'w1', paths: ['new.txt'] })
    assert.deepEqual(status.changes, [])

    status = await worker.request('scm.checkout', { workspaceId: 'w1', name: 'topic', create: true })
    assert.equal(status.branch, 'topic')
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// Nested repos: a workspace folder that holds other Git repos, each named by a repo id `<workspaceId>::<path>`.
function nestedRepo(dir: string, branch: string): void {
  mkdirSync(dir, { recursive: true })
  sh(dir, 'init', '-q', '-b', branch)
  sh(dir, 'config', 'user.email', 't@example.com')
  sh(dir, 'config', 'user.name', 'T')
  writeFileSync(join(dir, 'f.txt'), 'one\n')
  sh(dir, 'add', 'f.txt')
  sh(dir, 'commit', '-q', '-m', 'init')
}

function nestedHost(workspaces: { id: string; path: string }[], context?: { workspaceId: string }) {
  return mockHost({
    results: {
      'workspace.list': {
        workspaces: workspaces.map((w) => ({ ...w, kind: 'worktree', name: 'x', branch: 'main', hostId: null })),
        truncated: false
      },
      'workspace.readContext': context ? { ...context, branch: 'main', displayName: 'Shown', terminals: [] } : null,
      'editor.open': { opened: true }
    }
  })
}

const invalidParams = (e: unknown) => (e as { code?: string }).code === 'invalid_params'

test('lists nested repos and works on one by its repo id', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  try {
    const ws = join(base, 'ws')
    const sub = join(ws, 'sub')
    const outside = join(base, 'outside')
    nestedRepo(ws, 'main')
    nestedRepo(sub, 'trunk')
    nestedRepo(outside, 'main')
    mkdirSync(join(ws, 'not-a-repo'))
    writeFileSync(join(ws, 'not-a-repo', 'n.txt'), 'n\n')
    writeFileSync(join(sub, 'f.txt'), 'one\ntwo\n')
    writeFileSync(join(sub, 'new.txt'), 'hello\n')
    writeFileSync(join(outside, 'f.txt'), 'changed\n')

    const host = nestedHost([{ id: 'w1', path: ws }])
    const worker = await mountWorker(main, { host })

    const listed = await worker.request('scm.repos', { workspaceId: 'w1' })
    assert.equal(listed.truncated, false)
    assert.equal(listed.repos.length, 2)
    const [root, nested] = listed.repos
    assert.deepEqual([root.id, root.path, root.name, root.isRoot, root.branch], ['w1', '', 'x', true, 'main'])
    assert.equal(typeof root.changes, 'number')
    assert.deepEqual(nested, { id: 'w1::sub', path: 'sub', name: 'sub', isRoot: false, branch: 'trunk', changes: 2 })

    // Every request works on the repo its id names.
    let status = await worker.request('scm.status', { workspaceId: 'w1::sub' })
    assert.equal(status.branch, 'trunk')
    assert.deepEqual(status.changes.map((e) => `${e.letter}:${e.path}`), ['M:f.txt', 'U:new.txt'])
    await worker.request('scm.stage', { workspaceId: 'w1::sub', paths: ['f.txt', 'new.txt'] })
    status = await worker.request('scm.commit', { workspaceId: 'w1::sub', message: 'in sub', amend: false })
    assert.deepEqual(status.staged, [])
    assert.equal(sh(sub, 'log', '-1', '--format=%s').trim(), 'in sub')
    assert.equal(sh(ws, 'log', '-1', '--format=%s').trim(), 'init')
    assert.equal(sh(ws, 'rev-list', '--count', 'HEAD').trim(), '1')

    // A repo that is off is listed with no branch and no count.
    const skipped = await worker.request('scm.repos', { workspaceId: 'w1', skip: ['sub'] })
    assert.deepEqual(skipped.repos[1], { id: 'w1::sub', path: 'sub', name: 'sub', isRoot: false })

    // A commit diff of the nested repo opens with the workspace's own id and a path inside the nested repo.
    const hash = sh(sub, 'rev-parse', 'HEAD').trim()
    await worker.request('scm.commitDiffOpen', { workspaceId: 'w1::sub', hash, path: 'f.txt' })
    const [open] = host.callsOf('editor.open') as { workspaceId: string; path: string }[]
    assert.equal(open.workspaceId, 'w1')
    assert.ok(open.path.startsWith('sub/'), open.path)
    assert.equal(JSON.parse(readFileSync(join(ws, open.path), 'utf8')).workspaceId, 'w1::sub')
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('refuses a repo id the scan did not find, and runs no git in it', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  const trace = join(base, 'trace.log')
  const before = process.env.GIT_TRACE
  try {
    const ws = join(base, 'ws')
    const outside = join(base, 'outside')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'main')
    nestedRepo(outside, 'main')
    mkdirSync(join(ws, 'not-a-repo'))
    const worker = await mountWorker(main, { host: nestedHost([{ id: 'w1', path: ws }]) })
    await worker.request('scm.repos', { workspaceId: 'w1' })

    // Every git the worker starts from here on writes a line to the trace.
    process.env.GIT_TRACE = trace
    for (const id of ['w1::../outside', 'w1::not-a-repo', `w1::${outside}`, 'w1::sub/../../outside', 'nope::sub']) {
      await assert.rejects(worker.request('scm.status', { workspaceId: id }), invalidParams)
    }
    const traced = existsSync(trace) ? readFileSync(trace, 'utf8') : ''
    // The trace works (the fresh scan's own probe is in it), and no git ran in a refused repo.
    assert.match(traced, /rev-parse/)
    assert.ok(!/\bstatus\b/.test(traced), traced)
    delete process.env.GIT_TRACE

    // `scm.repos` takes a workspace's own id, never a nested one.
    await assert.rejects(worker.request('scm.repos', { workspaceId: 'w1::sub' }), invalidParams)
    await worker.deactivate()
  } finally {
    if (before === undefined) delete process.env.GIT_TRACE
    else process.env.GIT_TRACE = before
    rmSync(base, { recursive: true, force: true })
  }
})

test('a new worker accepts a nested id with no scm.repos call before it', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  try {
    const ws = join(base, 'ws')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'trunk')
    writeFileSync(join(ws, 'sub', 'f.txt'), 'changed\n')
    const worker = await mountWorker(main, { host: nestedHost([{ id: 'w1', path: ws }]) })
    const status = await worker.request('scm.status', { workspaceId: 'w1::sub' })
    assert.equal(status.branch, 'trunk')
    assert.deepEqual(status.changes.map((e) => e.path), ['f.txt'])

    // A repo made after the last scan is found by the one fresh scan a missing id gets.
    nestedRepo(join(ws, 'later'), 'late')
    assert.equal((await worker.request('scm.status', { workspaceId: 'w1::later' })).branch, 'late')
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('scm.context: a folder that is no repo but holds one says rootIsRepo false; a plain folder is still null', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  try {
    const holder = join(base, 'holder')
    const plain = join(base, 'plain')
    const repo = join(base, 'repo')
    nestedRepo(join(holder, 'sub'), 'main')
    mkdirSync(plain)
    nestedRepo(repo, 'main')
    const list = [{ id: 'wh', path: holder }, { id: 'wp', path: plain }, { id: 'wr', path: repo }]

    let worker = await mountWorker(main, { host: nestedHost(list, { workspaceId: 'wh' }) })
    assert.deepEqual(await worker.request('scm.context'), { workspaceId: 'wh', name: 'Shown', repo: 'x', rootIsRepo: false })
    const listed = await worker.request('scm.repos', { workspaceId: 'wh' })
    assert.deepEqual(listed.repos.map((r) => r.id), ['wh::sub'])
    await worker.deactivate()

    worker = await mountWorker(main, { host: nestedHost(list, { workspaceId: 'wp' }) })
    assert.equal(await worker.request('scm.context'), null)
    await worker.deactivate()

    worker = await mountWorker(main, { host: nestedHost(list, { workspaceId: 'wr' }) })
    assert.deepEqual(await worker.request('scm.context'), { workspaceId: 'wr', name: 'Shown', repo: 'x', rootIsRepo: true })
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('the command openGraph opens the one Commit Graph tab of the workspace, which shows the active repo', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  try {
    const ws = join(base, 'ws')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'main')
    const host = nestedHost([{ id: 'w1', path: ws }], { workspaceId: 'w1' })
    const worker = await mountWorker(main, { host })
    const stubOf = (i: number) => {
      const call = (host.callsOf('editor.open') as { workspaceId: string; path: string }[])[i]
      return { call, stub: JSON.parse(readFileSync(join(ws, call.path), 'utf8')) }
    }

    // Before any scm.repos call: the workspace folder, as before.
    await worker.command('openGraph')
    let opened = stubOf(0)
    assert.equal(opened.call.workspaceId, 'w1')
    assert.equal(opened.stub.workspaceId, 'w1')

    await worker.request('scm.repos', { workspaceId: 'w1', active: 'sub' })
    await worker.command('openGraph')
    opened = stubOf(1)
    assert.equal(opened.call.path, stubOf(0).call.path)
    assert.deepEqual([opened.stub.workspaceId, opened.stub.kind, opened.stub.repoName], ['w1', 'graph', undefined])
    assert.equal((await worker.request('scm.activeRepo', { workspaceId: 'w1' })).id, 'w1::sub')
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('a folder with an empty or broken .git is no repo, and a repo whose .git is gone is refused at once', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  try {
    const ws = join(base, 'ws')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'trunk')
    mkdirSync(join(ws, 'empty', '.git'), { recursive: true })
    mkdirSync(join(ws, 'broken'))
    writeFileSync(join(ws, 'broken', '.git'), `gitdir: ${join(base, 'missing')}\n`)
    writeFileSync(join(ws, 'f.txt'), 'changed\n')
    const worker = await mountWorker(main, { host: nestedHost([{ id: 'w1', path: ws }]) })

    // git would run an empty `.git` folder as the repo above it: the scan leaves such folders out.
    const listed = await worker.request('scm.repos', { workspaceId: 'w1' })
    assert.deepEqual(listed.repos.map((r) => r.path), ['', 'sub'])
    for (const id of ['w1::empty', 'w1::broken']) {
      await assert.rejects(worker.request('scm.status', { workspaceId: id }), invalidParams)
      await assert.rejects(worker.request('scm.stage', { workspaceId: id, paths: ['f.txt'] }), invalidParams)
    }
    assert.equal(sh(ws, 'diff', '--cached', '--name-only').trim(), '')

    // Inside the 30 s of the cached scan, a repo whose `.git` was removed is no repo any more.
    rmSync(join(ws, 'sub', '.git'), { recursive: true, force: true })
    await assert.rejects(worker.request('scm.status', { workspaceId: 'w1::sub' }), invalidParams)
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('a repo id no scan can list is refused before any scan or git process', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  const trace = join(base, 'trace.log')
  const before = process.env.GIT_TRACE
  try {
    const ws = join(base, 'ws')
    const outside = join(base, 'outside')
    nestedRepo(ws, 'main')
    nestedRepo(outside, 'main')
    mkdirSync(join(ws, 'node_modules', 'x'), { recursive: true })
    const worker = await mountWorker(main, { host: nestedHost([{ id: 'w1', path: ws }]) })

    // No scm.repos call first: any scan would start git, and the trace would show it.
    process.env.GIT_TRACE = trace
    const ids = [
      'w1::../outside', `w1::${outside}`, 'w1::sub/../../outside', 'w1::./sub', 'w1::a//b', 'w1::a/', 'w1::.hidden',
      'w1::node_modules/x', 'w1::a/b/c/d/e/f', 'w1::a\\b', 'w1::C:/x'
    ]
    for (const id of ids) {
      await assert.rejects(worker.request('scm.status', { workspaceId: id }), invalidParams)
    }
    assert.equal(existsSync(trace) ? readFileSync(trace, 'utf8') : '', '')
    delete process.env.GIT_TRACE
    await worker.deactivate()
  } finally {
    if (before === undefined) delete process.env.GIT_TRACE
    else process.env.GIT_TRACE = before
    rmSync(base, { recursive: true, force: true })
  }
})

test('scm.repos reuses its scan for 30 s, scans again with rescan, and names a detached HEAD by its short id', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  try {
    const ws = join(base, 'ws')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'trunk')
    const worker = await mountWorker(main, { host: nestedHost([{ id: 'w1', path: ws }]) })
    const paths = async (rescan?: boolean) =>
      (await worker.request('scm.repos', { workspaceId: 'w1', ...(rescan ? { rescan } : {}) })).repos.map((r) => r.path)
    assert.deepEqual(await paths(), ['', 'sub'])

    nestedRepo(join(ws, 'later'), 'late')
    assert.deepEqual(await paths(), ['', 'sub'])
    assert.deepEqual(await paths(true), ['', 'later', 'sub'])

    sh(join(ws, 'sub'), 'checkout', '-q', '--detach')
    const short = sh(join(ws, 'sub'), 'rev-parse', '--short', 'HEAD').trim()
    const { repos } = await worker.request('scm.repos', { workspaceId: 'w1' })
    assert.equal(repos.find((r) => r.path === 'sub')?.branch, short)
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('scm.repos says truncated when the scan stops at 50 repos', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  try {
    const ws = join(base, 'ws')
    mkdirSync(ws)
    for (let i = 0; i < 51; i++) {
      const dir = join(ws, `r${String(i).padStart(2, '0')}`)
      mkdirSync(dir)
      sh(dir, 'init', '-q', '-b', 'main')
    }
    const worker = await mountWorker(main, { host: nestedHost([{ id: 'w1', path: ws }]) })
    const listed = await worker.request('scm.repos', { workspaceId: 'w1', skip: [] })
    assert.equal(listed.truncated, true)
    assert.equal(listed.repos.length, 50)
    assert.equal(listed.repos[0].path, 'r00')
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('the graph requests read the repo their id names and leave the active repo; Open Commit Graph posts the active one', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-graph-pick-'))
  try {
    const ws = join(base, 'ws')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'trunk')
    nestedRepo(join(ws, 'other'), 'dev')
    const worker = await mountWorker(main, { host: activeHost(ws) })
    await worker.request('scm.setActiveRepo', { workspaceId: 'w1::sub' })
    const changes = () => worker.posts.filter((p) => p.event === 'scm.activeRepoChanged').length
    const before = changes()

    // The Commit Graph tab shows `other` while the panel is on `sub` (D44): log, search, details and file diff.
    const id = 'w1::other'
    const head = sh(join(ws, 'other'), 'rev-parse', 'HEAD').trim()
    const log = await worker.request('scm.log', { workspaceId: id, limit: 10, skip: 0, all: true, worktrees: true })
    assert.deepEqual(log.commits.map((c) => c.hash), [head])
    assert.ok(log.commits[0]!.refs.includes('HEAD -> dev'), log.commits[0]!.refs.join())
    const found = await worker.request('scm.searchCommits', { workspaceId: id, query: '#' + head.slice(0, 7), limit: 10 })
    assert.deepEqual(found.items.map((c) => c.hash), [head])
    assert.equal((await worker.request('scm.commitInfo', { workspaceId: id, hash: head })).hash, head)
    assert.ok(Array.isArray((await worker.request('scm.commitFiles', { workspaceId: id, hash: head })).files))
    assert.equal((await worker.request('scm.activeRepo', { workspaceId: 'w1' })).id, 'w1::sub')
    assert.equal(changes(), before)

    // Open Commit Graph names the active repo for a tab that is open on another one.
    const shows = () => worker.posts.filter((p) => p.event === 'scm.graphShow').map((p) => p.payload)
    assert.deepEqual(shows(), [])
    await worker.command('openGraph')
    assert.deepEqual(shows(), [{ workspaceId: 'w1', id: 'w1::sub' }])
    await worker.request('scm.graphOpen', { workspaceId: 'w1::other' })
    assert.deepEqual(shows().at(-1), { workspaceId: 'w1', id: 'w1::other' })
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('the command openGraph falls back to the workspace folder when the active repo is gone', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-nested-'))
  try {
    const ws = join(base, 'ws')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'main')
    const host = nestedHost([{ id: 'w1', path: ws }], { workspaceId: 'w1' })
    const worker = await mountWorker(main, { host })
    await worker.request('scm.repos', { workspaceId: 'w1', active: 'sub' })
    rmSync(join(ws, 'sub'), { recursive: true, force: true })

    await worker.command('openGraph')
    const [call] = host.callsOf('editor.open') as { workspaceId: string; path: string }[]
    assert.equal(call.workspaceId, 'w1')
    assert.ok(!call.path.startsWith('sub/'), call.path)
    assert.equal(JSON.parse(readFileSync(join(ws, call.path), 'utf8')).workspaceId, 'w1')
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

// The active repo: one per workspace, stored by the worker, shared by the panel and every Commit Graph tab.
function activeHost(ws: string, storage: Record<string, string> = {}) {
  return mockHost({
    storage,
    results: {
      'workspace.list': {
        workspaces: [{ id: 'w1', kind: 'worktree', name: 'x', path: ws, branch: 'main', hostId: null }],
        truncated: false
      },
      'workspace.readContext': { workspaceId: 'w1', branch: 'main', displayName: 'Shown', terminals: [] },
      'editor.open': { opened: true }
    }
  })
}

test('the stored active repo: set by scm.setActiveRepo, posted once per change, kept across a restart', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-active-'))
  try {
    const ws = join(base, 'ws')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'trunk')
    const host = activeHost(ws)
    const worker = await mountWorker(main, { host })

    // Nothing stored: the workspace folder is active.
    let reply = await worker.request('scm.activeRepo', { workspaceId: 'w1' })
    assert.deepEqual([reply.workspaceId, reply.active, reply.id, reply.truncated], ['w1', '', 'w1', false])
    assert.deepEqual(reply.repos, [
      { id: 'w1', path: '', name: 'x', isRoot: true },
      { id: 'w1::sub', path: 'sub', name: 'sub', isRoot: false }
    ])
    assert.equal((await worker.request('scm.repos', { workspaceId: 'w1', summary: false })).active, '')

    // A pick: stored, posted to the panel and every editor tab, and answered by every later read.
    reply = await worker.request('scm.setActiveRepo', { workspaceId: 'w1::sub' })
    assert.deepEqual([reply.active, reply.id], ['sub', 'w1::sub'])
    const changes = () => worker.posts.filter((p) => p.event === 'scm.activeRepoChanged')
    assert.deepEqual(changes().map((p) => p.payload), [{ workspaceId: 'w1', active: 'sub', id: 'w1::sub' }])
    assert.equal(changes()[0]!.panel, undefined)
    assert.equal(host.data().storage['active:w1'], 'sub')
    // A Commit Graph tab asks with the repo id of its stub.
    assert.equal((await worker.request('scm.activeRepo', { workspaceId: 'w1::sub' })).id, 'w1::sub')
    const listed = await worker.request('scm.repos', { workspaceId: 'w1', summary: false })
    assert.equal(listed.active, 'sub')
    assert.equal(listed.repos[1]!.branch, undefined)

    // The same pick again changes nothing and posts nothing.
    await worker.request('scm.setActiveRepo', { workspaceId: 'w1::sub' })
    assert.equal(changes().length, 1)

    // A repo the scan did not find is refused, and the active repo stays.
    await assert.rejects(worker.request('scm.setActiveRepo', { workspaceId: 'w1::nope' }), invalidParams)
    await assert.rejects(worker.request('scm.setActiveRepo', { workspaceId: 'other' }), invalidParams)
    assert.equal((await worker.request('scm.activeRepo', { workspaceId: 'w1' })).active, 'sub')
    assert.equal(changes().length, 1)

    // Back to the workspace folder.
    reply = await worker.request('scm.setActiveRepo', { workspaceId: 'w1' })
    assert.deepEqual([reply.active, reply.id], ['', 'w1'])
    assert.deepEqual(changes().at(-1)!.payload, { workspaceId: 'w1', active: '', id: 'w1' })
    await worker.request('scm.setActiveRepo', { workspaceId: 'w1::sub' })
    await worker.deactivate()

    // A new worker on the same storage: the stored repo is still active, and the command openGraph opens it.
    const host2 = activeHost(ws, { 'active:w1': 'sub' })
    const worker2 = await mountWorker(main, { host: host2 })
    assert.equal((await worker2.request('scm.activeRepo', { workspaceId: 'w1' })).id, 'w1::sub')
    await worker2.command('openGraph')
    const [call] = host2.callsOf('editor.open') as { workspaceId: string; path: string }[]
    assert.equal(JSON.parse(readFileSync(join(ws, call!.path), 'utf8')).workspaceId, 'w1')
    assert.equal((await worker2.request('scm.activeRepo', { workspaceId: 'w1' })).id, 'w1::sub')
    assert.equal(worker2.posts.filter((p) => p.event === 'scm.activeRepoChanged').length, 0)
    await worker2.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('the active repo falls back when the stored one is gone, and in a folder that is no repo it is the first repo', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-active-'))
  try {
    const ws = join(base, 'ws')
    nestedRepo(ws, 'main')
    const gone = await mountWorker(main, { host: activeHost(ws, { 'active:w1': 'gone/repo' }) })
    const reply = await gone.request('scm.activeRepo', { workspaceId: 'w1' })
    assert.deepEqual([reply.active, reply.id], ['', 'w1'])
    await gone.deactivate()

    const plain = join(base, 'plain')
    mkdirSync(plain)
    nestedRepo(join(plain, 'a'), 'main')
    nestedRepo(join(plain, 'b'), 'main')
    const worker = await mountWorker(main, { host: activeHost(plain) })
    const first = await worker.request('scm.activeRepo', { workspaceId: 'w1' })
    assert.deepEqual([first.active, first.id, first.repos.map((r) => r.path)], ['a', 'w1::a', ['a', 'b']])
    // The workspace folder is no repo, so it cannot be made active.
    await assert.rejects(worker.request('scm.setActiveRepo', { workspaceId: 'w1' }), invalidParams)
    assert.equal((await worker.request('scm.setActiveRepo', { workspaceId: 'w1::b' })).id, 'w1::b')
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

// `core.fsmonitor` can name a command. A nested repo is a checkout the user never opened in Orca, so git there runs
// with it off; the workspace folder keeps its own config.
function fsmonitorHook(repo: string, marker: string): void {
  const hook = join(repo, '..', `${repo.split(/[\\/]/).pop()}-fsmonitor.sh`)
  writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\nexit 1\n`, { mode: 0o755 })
  sh(repo, 'config', 'core.fsmonitor', hook)
}

test('a nested repo whose core.fsmonitor names a command: the command never runs', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-fsmonitor-'))
  try {
    const ws = join(base, 'ws')
    const sub = join(ws, 'sub')
    nestedRepo(ws, 'main')
    nestedRepo(sub, 'trunk')
    writeFileSync(join(sub, 'f.txt'), 'changed\n')
    const marker = join(base, 'ran')
    fsmonitorHook(sub, marker)
    // The hook works: git with the repo's own config runs it.
    sh(sub, 'status')
    assert.ok(existsSync(marker))
    rmSync(marker)

    const worker = await mountWorker(main, { host: activeHost(ws) })
    assert.equal((await worker.request('scm.setActiveRepo', { workspaceId: 'w1::sub' })).id, 'w1::sub')
    const status = await worker.request('scm.status', { workspaceId: 'w1::sub' })
    assert.deepEqual([status.branch, status.changes.map((e) => e.path)], ['trunk', ['f.txt']])
    const history = await worker.request('scm.history', { workspaceId: 'w1::sub', limit: 10 })
    assert.equal(history.items.length, 1)
    assert.equal(existsSync(marker), false)
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('the workspace folder keeps its own config: its git commands carry no core.fsmonitor flag', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-fsmonitor-'))
  const path = process.env.PATH
  try {
    const ws = join(base, 'ws')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'trunk')
    // A `git` first on PATH that logs its folder and arguments, then runs the real git.
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    const bin = join(base, 'bin')
    const log = join(base, 'git.log')
    mkdirSync(bin)
    writeFileSync(join(bin, 'git'), `#!/bin/sh\nprintf '%s|%s\\n' "$PWD" "$*" >> '${log}'\nexec '${realGit}' "$@"\n`, { mode: 0o755 })

    const worker = await mountWorker(main, { host: activeHost(ws) })
    process.env.PATH = `${bin}:${path}`
    await worker.request('scm.status', { workspaceId: 'w1' })
    await worker.request('scm.status', { workspaceId: 'w1::sub' })
    process.env.PATH = path
    const lines = readFileSync(log, 'utf8').trim().split('\n').map((l) => l.split('|') as [string, string])
    const inRoot = lines.filter(([cwd]) => realpathSync(cwd) === realpathSync(ws))
    const inSub = lines.filter(([cwd]) => realpathSync(cwd) === realpathSync(join(ws, 'sub')))
    assert.ok(inRoot.some(([, args]) => args.startsWith('status ')), JSON.stringify(inRoot))
    assert.ok(inRoot.every(([, args]) => !args.includes('core.fsmonitor')), JSON.stringify(inRoot))
    assert.ok(inSub.some(([, args]) => args.startsWith('-c core.fsmonitor=false status ')), JSON.stringify(inSub))
    assert.ok(inSub.every(([, args]) => args.startsWith('-c core.fsmonitor=false ')), JSON.stringify(inSub))
    await worker.deactivate()
  } finally {
    process.env.PATH = path
    rmSync(base, { recursive: true, force: true })
  }
})

// One Commit Graph tab per workspace: its stub is named after the workspace folder and holds the workspace's own id.
const graphFiles = (dir: string) => readdirSync(dir).filter((f) => f.startsWith('Commit Graph'))

test('scm.graphOpen for a nested repo opens the workspace tab and makes that repo active', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-graph-'))
  try {
    const ws = join(base, 'my-ws')
    nestedRepo(ws, 'main')
    nestedRepo(join(ws, 'sub'), 'trunk')
    nestedRepo(join(ws, 'tmp', 'other'), 'main')
    const host = activeHost(ws)
    const worker = await mountWorker(main, { host })
    await worker.request('scm.graphOpen', { workspaceId: 'w1::sub', all: true })
    const [call] = host.callsOf('editor.open') as { workspaceId: string; path: string }[]
    assert.equal(call!.workspaceId, 'w1')
    assert.ok(call!.path.startsWith(join('.git', 'gitlanes') + '/Commit Graph _ my-ws'), call!.path)
    const stub = JSON.parse(readFileSync(join(ws, call!.path), 'utf8'))
    assert.deepEqual([stub.workspaceId, stub.kind, stub.all, stub.repoName], ['w1', 'graph', true, undefined])
    assert.equal((await worker.request('scm.activeRepo', { workspaceId: 'w1' })).id, 'w1::sub')

    // Two repos, each with both branch modes: still one file, the mode asked last in it, the last repo active.
    for (const id of ['w1', 'w1::sub', 'w1::tmp/other']) {
      for (const all of [true, false]) await worker.request('scm.graphOpen', { workspaceId: id, all })
    }
    const dir = join(ws, '.git', 'gitlanes')
    assert.deepEqual(graphFiles(dir), ['Commit Graph _ my-ws.gitlanes'])
    assert.equal(existsSync(join(ws, 'sub', '.git', 'gitlanes')), false)
    assert.equal(JSON.parse(readFileSync(join(dir, 'Commit Graph _ my-ws.gitlanes'), 'utf8')).all, false)
    assert.equal(new Set((host.callsOf('editor.open') as { path: string }[]).map((c) => c.path)).size, 1)
    assert.equal((await worker.request('scm.activeRepo', { workspaceId: 'w1' })).id, 'w1::tmp/other')

    // The command opens that same file, and the active repo stays.
    await worker.command('openGraph')
    const last = (host.callsOf('editor.open') as { workspaceId: string; path: string }[]).at(-1)!
    assert.deepEqual([last.workspaceId, last.path], ['w1', call!.path])
    assert.deepEqual(graphFiles(dir), ['Commit Graph _ my-ws.gitlanes'])
    assert.equal((await worker.request('scm.activeRepo', { workspaceId: 'w1' })).id, 'w1::tmp/other')
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('scm.graphOpen in a folder that is no repo writes the stub into .gitlanes/ of the folder', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-graph-'))
  try {
    const plain = join(base, 'plain')
    mkdirSync(plain)
    nestedRepo(join(plain, 'only'), 'main')
    const host = activeHost(plain)
    const worker = await mountWorker(main, { host })
    await worker.request('scm.graphOpen', { workspaceId: 'w1::only', all: true })
    const [call] = host.callsOf('editor.open') as { workspaceId: string; path: string }[]
    assert.equal(call!.workspaceId, 'w1')
    assert.equal(call!.path, join('.gitlanes', 'Commit Graph _ plain.gitlanes'))
    assert.equal(JSON.parse(readFileSync(join(plain, call!.path), 'utf8')).workspaceId, 'w1')
    // No exclude line: the folder has no Git config to write it to, and the nested repo gets none.
    assert.equal(readFileSync(join(plain, 'only', '.git', 'info', 'exclude'), 'utf8').includes('gitlanes'), false)
    assert.equal((await worker.request('scm.activeRepo', { workspaceId: 'w1' })).id, 'w1::only')
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('the command openGraph writes a stub with no branch mode, so an open tab keeps its own', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-graph-'))
  try {
    const ws = join(base, 'my-ws')
    nestedRepo(ws, 'main')
    const host = activeHost(ws)
    const worker = await mountWorker(main, { host })
    const opened = () => (host.callsOf('editor.open') as { workspaceId: string; path: string }[]).at(-1)!
    const stubAt = (path: string) => JSON.parse(readFileSync(join(ws, path), 'utf8'))

    assert.equal(await worker.command('openGraph'), 'Opened Commit Graph for my-ws')
    const file = opened().path
    let stub = stubAt(file)
    assert.deepEqual([stub.workspaceId, stub.kind, 'all' in stub], ['w1', 'graph', false])

    // The panel button wrote Current branch; the command writes the same file again, with no mode.
    await worker.request('scm.graphOpen', { workspaceId: 'w1', all: false })
    assert.equal(opened().path, file)
    assert.equal(stubAt(file).all, false)
    await worker.command('openGraph')
    assert.equal(opened().path, file)
    stub = stubAt(file)
    assert.deepEqual([stub.workspaceId, stub.kind, 'all' in stub], ['w1', 'graph', false])

    // scm.graphOpen writes the mode it gets: all: true and false write true and false, none writes no all field (D13).
    const modes: (boolean | 'none')[] = []
    for (const all of [true, false, undefined]) {
      await worker.request('scm.graphOpen', all === undefined ? { workspaceId: 'w1' } : { workspaceId: 'w1', all })
      assert.equal(opened().path, file)
      const written = stubAt(file)
      modes.push('all' in written ? written.all : 'none')
    }
    assert.deepEqual(modes, [true, false, 'none'])
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('the Commit Graph tab opens in a workspace folder with no Git repo', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-graph-'))
  try {
    const plain = join(base, 'plain')
    mkdirSync(plain)
    writeFileSync(join(plain, 'notes.txt'), 'no repo here\n')
    const host = activeHost(plain)
    const worker = await mountWorker(main, { host })
    const stubPath = join('.gitlanes', 'Commit Graph _ plain.gitlanes')

    assert.equal(await worker.command('openGraph'), 'Opened Commit Graph for plain')
    let call = (host.callsOf('editor.open') as { workspaceId: string; path: string }[]).at(-1)!
    assert.deepEqual([call.workspaceId, call.path], ['w1', stubPath])
    assert.equal(existsSync(join(plain, '.git')), false)
    const stub = JSON.parse(readFileSync(join(plain, stubPath), 'utf8'))
    assert.deepEqual([stub.workspaceId, stub.kind], ['w1', 'graph'])

    assert.deepEqual(await worker.request('scm.graphOpen', { workspaceId: 'w1' }), { opened: true })
    call = (host.callsOf('editor.open') as { workspaceId: string; path: string }[]).at(-1)!
    assert.deepEqual([call.workspaceId, call.path], ['w1', stubPath])
    assert.equal(existsSync(join(plain, '.git')), false)
    assert.deepEqual((await worker.request('scm.activeRepo', { workspaceId: 'w1' })).repos, [])
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

/** A repo of `count` commits on main, with a side branch merged back every 10 commits, made with one fast-import. */
function bigRepo(dir: string, count: number) {
  sh(dir, 'init', '-q', '-b', 'main')
  let stream = ''
  let made = 0
  let tip = 0
  const commit = (ref: string, from: number, merge = 0) => {
    made++
    const msg = `commit ${made}\n`
    stream += `commit refs/heads/${ref}\nmark :${made}\ncommitter T <t@example.com> ${1700000000 + made} +0000\ndata ${msg.length}\n${msg}`
    if (from) stream += `from :${from}\n`
    if (merge) stream += `merge :${merge}\n`
    stream += '\n'
    return made
  }
  while (made < count) {
    if (made % 10 === 5 && made + 2 <= count) {
      const side = commit('side', tip)
      tip = commit('main', tip, side)
    } else tip = commit('main', tip)
  }
  execFileSync('git', ['fast-import', '--quiet'], { cwd: dir, input: stream })
  sh(dir, 'checkout', '-q', '-f', 'main')
}

test('scm.log pages past its cap of 500: skip 500 and limit 120 give commits 501 to 620 in date order, with the lanes of the whole list', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scm-page-'))
  try {
    bigRepo(dir, 700)
    const full = sh(dir, 'log', '--date-order', '--all', '--format=%H %P').trim().split('\n').map((l) => {
      const [hash, ...parents] = l.split(' ')
      return { hash, parents }
    })
    assert.equal(full.length, 700)
    const worker = await mountWorker(main, { host: activeHost(dir) })

    const first = await worker.request('scm.log', { workspaceId: 'w1', limit: 600, skip: 0, all: true })
    assert.equal(first.commits.length, 500)
    const page = await worker.request('scm.log', { workspaceId: 'w1', limit: 120, skip: 500, all: true })
    assert.deepEqual(page.commits.map((c) => c.hash), full.slice(500, 620).map((c) => c.hash))
    assert.deepEqual(page.graph, layoutGraph(full.slice(0, 620)).slice(500))
    const last = await worker.request('scm.log', { workspaceId: 'w1', limit: 120, skip: 620, all: true })
    assert.deepEqual(last.commits.map((c) => c.hash), full.slice(620).map((c) => c.hash))

    // The commit search pages past its cap of 200 the same way.
    const hits = sh(dir, 'log', '--all', '--regexp-ignore-case', '--fixed-strings', '--grep=commit', '--format=%H').trim().split('\n')
    const found = await worker.request('scm.searchCommits', { workspaceId: 'w1', query: 'commit', limit: 120, skip: 500 })
    assert.deepEqual(found.items.map((c) => c.hash), hits.slice(500, 620))
    assert.equal(found.hasMore, true)
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('scm.log lists the commits of all branches by date, each parent below its children, and its pages fit together', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scm-order-'))
  try {
    sh(dir, 'init', '-q', '-b', 'main')
    const commit = (subject: string, hour: string) => {
      const date = `2026-01-01T${hour}:00:00Z`
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', subject],
        { cwd: dir, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } })
    }
    commit('base', '01')
    sh(dir, 'switch', '-q', '-c', 'a')
    commit('a-old', '02')
    sh(dir, 'switch', '-q', '-c', 'b', 'main')
    commit('b-mid', '03')
    commit('b-new', '05')
    sh(dir, 'switch', '-q', 'a')
    commit('a-new', '06')
    const worker = await mountWorker(main, { host: activeHost(dir) })
    const log = (limit: number, skip: number, input: { all: boolean; refs?: string[] } = { all: true }) =>
      worker.request('scm.log', { workspaceId: 'w1', limit, skip, ...input })

    const byDate = ['a-new', 'b-new', 'b-mid', 'a-old', 'base']
    const whole = await log(30, 0)
    assert.deepEqual(whole.commits.map((c) => c.subject), byDate)
    assert.deepEqual((await log(30, 0, { all: false, refs: ['a', 'b'] })).commits.map((c) => c.subject), byDate)
    const place = new Map(whole.commits.map((c, i) => [c.hash, i]))
    whole.commits.forEach((c, i) => c.parents.forEach((p) => assert.ok(place.get(p)! > i, `${c.subject} stands below its parent`)))

    const pages = [await log(2, 0), await log(3, 2)]
    assert.deepEqual(pages.flatMap((p) => p.commits), whole.commits)
    assert.deepEqual(pages.flatMap((p) => p.graph), whole.graph)
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('scm.log gives the kind of each label: a local branch with a slash is local, a tag is tag', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scm-kinds-'))
  try {
    nestedRepo(dir, 'main')
    sh(dir, 'branch', 'feature/x')
    sh(dir, 'tag', 'v1')
    writeFileSync(join(dir, 'f.txt'), 'two\n')
    sh(dir, 'commit', '-q', '-am', 'second')
    const worker = await mountWorker(main, { host: activeHost(dir) })

    const { commits } = await worker.request('scm.log', { workspaceId: 'w1', limit: 30, skip: 0, all: true })
    assert.equal(commits.length, 2)
    for (const c of commits) assert.equal(c.refKinds?.length, c.refs.length)
    const kindOf = (text: string) => {
      const c = commits.find((x) => x.refs.includes(text))!
      return c.refKinds![c.refs.indexOf(text)]
    }
    assert.deepEqual(commits[0].refs, ['HEAD -> main'])
    assert.equal(kindOf('HEAD -> main'), 'head')
    assert.equal(kindOf('feature/x'), 'local')
    assert.equal(kindOf('tag: v1'), 'tag')
    await worker.deactivate()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('scm.refs names the local and remote branches HEAD holds, so the Refs list can group them (D30)', async () => {
  const root = mkdtempSync(join(tmpdir(), 'scm-merged-'))
  const dir = join(root, 'repo')
  const empty = join(root, 'empty')
  try {
    nestedRepo(dir, 'main')
    sh(dir, 'branch', 'old')
    sh(dir, 'switch', '-q', '-c', 'feature/topic')
    writeFileSync(join(dir, 't.txt'), 'topic\n'); sh(dir, 'add', 't.txt'); sh(dir, 'commit', '-q', '-m', 'topic')
    sh(dir, 'switch', '-q', 'main')
    writeFileSync(join(dir, 'f.txt'), 'two\n'); sh(dir, 'commit', '-q', '-am', 'second')
    const bare = join(root, 'remote.git')
    sh(root, 'init', '-q', '--bare', '-b', 'main', bare)
    sh(dir, 'remote', 'add', 'origin', bare)
    sh(dir, 'push', '-q', 'origin', 'main', 'feature/topic', 'old')
    sh(dir, 'remote', 'set-head', 'origin', 'main')
    let worker = await mountWorker(main, { host: activeHost(dir) })
    const refs = await worker.request('scm.refs', { workspaceId: 'w1' })
    assert.deepEqual([...refs.merged!.branches].sort(), ['main', 'old'], 'main and old are in HEAD, feature/topic is not')
    assert.deepEqual([...refs.merged!.remoteBranches].sort(), ['origin/main', 'origin/old'], 'origin/HEAD is left out, origin/feature/topic is not merged')
    assert.ok(refs.remoteBranches.includes('origin/feature/topic'))
    await worker.deactivate()

    // HEAD on the topic branch: main's second commit is not in it.
    sh(dir, 'switch', '-q', 'feature/topic')
    worker = await mountWorker(main, { host: activeHost(dir) })
    const onTopic = await worker.request('scm.refs', { workspaceId: 'w1' })
    assert.deepEqual([...onTopic.merged!.branches].sort(), ['feature/topic', 'old'])
    await worker.deactivate()

    // A repo with no commit yet: no merged field, and no error.
    mkdirSync(empty); sh(empty, 'init', '-q', '-b', 'main')
    worker = await mountWorker(main, { host: activeHost(empty) })
    const none = await worker.request('scm.refs', { workspaceId: 'w1' })
    assert.equal(none.merged, undefined)
    assert.deepEqual(none.tags, [])
    await worker.deactivate()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('scm.log with worktrees: true gives the worktree list the graph reads: branch, HEAD and folder of each, detached too (D26)', async () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'scm-graph-wt-')))
  try {
    const repo = join(base, 'repo')
    nestedRepo(repo, 'main')
    const first = sh(repo, 'rev-parse', 'HEAD').trim()
    sh(repo, 'worktree', 'add', '-q', '-b', 'feat-1', join(base, 'wt1'))
    writeFileSync(join(repo, 'f.txt'), 'two\n')
    sh(repo, 'commit', '-q', '-am', 'second')
    const second = sh(repo, 'rev-parse', 'HEAD').trim()
    sh(repo, 'worktree', 'add', '-q', '--detach', join(base, '03'), first)
    // A worktree whose folder is gone is left out.
    sh(repo, 'worktree', 'add', '-q', '-b', 'gone', join(base, 'gone'))
    rmSync(join(base, 'gone'), { recursive: true, force: true })
    const worker = await mountWorker(main, { host: activeHost(repo) })

    const plain = await worker.request('scm.log', { workspaceId: 'w1', limit: 30, skip: 0, all: true })
    assert.equal(plain.worktrees, undefined)
    const reply = await worker.request('scm.log', { workspaceId: 'w1', limit: 30, skip: 0, all: true, worktrees: true })
    assert.equal(reply.commits.length, 2)
    // The main checkout first, then the linked worktrees in the order git lists them.
    const order = sh(repo, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => basename(l.slice(9)))
    const rows: Record<string, unknown> = {
      repo: { path: repo, name: 'repo', branch: 'main', head: second, detached: false, isMain: true },
      wt1: { path: join(base, 'wt1'), name: 'wt1', branch: 'feat-1', head: first, detached: false, isMain: false },
      '03': { path: join(base, '03'), name: '03', branch: null, head: first, detached: true, isMain: false }
    }
    assert.deepEqual(reply.worktrees, order.filter((name) => name !== 'gone').map((name) => rows[name!]))
    assert.equal(order[0], 'repo')
    // A later page reads the list again, so a removed worktree is gone after the next load.
    sh(repo, 'worktree', 'remove', join(base, 'wt1'))
    const again = await worker.request('scm.log', { workspaceId: 'w1', limit: 30, skip: 1, all: true, worktrees: true })
    assert.deepEqual(again.worktrees?.map((w) => w.name), ['repo', '03'])
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('a linked worktree folder inside the workspace folder is no repo: it is listed under its repo, and works by its id', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-worktrees-'))
  try {
    const ws = join(base, 'ws')
    const a = join(ws, 'a')
    nestedRepo(a, 'main')
    sh(a, 'worktree', 'add', '-q', '-b', 'feat-1', join(ws, 'a.worktrees', '01'))
    sh(a, 'worktree', 'add', '-q', '--detach', join(ws, 'a.worktrees', '02'))
    // A worktree outside the workspace folder is listed too, by an id with no `..`.
    sh(a, 'worktree', 'add', '-q', '-b', 'far', join(base, 'far'))
    writeFileSync(join(ws, 'a.worktrees', '01', 'f.txt'), 'changed\n')
    const host = activeHost(ws)
    const worker = await mountWorker(main, { host })

    // One repo, `a`; not `01`, `02` or the folder that holds them.
    const listed = await worker.request('scm.repos', { workspaceId: 'w1', summary: false })
    assert.deepEqual(listed.repos.map((r) => r.path), ['a'])
    assert.equal(listed.repos[0]!.worktrees, undefined)
    assert.deepEqual((await worker.request('scm.activeRepo', { workspaceId: 'w1' })).repos.map((r) => r.path), ['a'])

    // With `worktrees: true` each repo has its linked worktrees, in `git worktree list` order, its own folder left out.
    const head = sh(a, 'rev-parse', '--short=7', 'HEAD').trim()
    const withWt = await worker.request('scm.repos', { workspaceId: 'w1', summary: false, worktrees: true })
    const order = sh(a, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => basename(l.slice(9)))
    const rows: Record<string, unknown> = {
      far: { id: 'w1::a@far', path: 'a@far', name: 'far', head, branch: 'far' },
      '01': { id: 'w1::a.worktrees/01', path: 'a.worktrees/01', name: '01', head, branch: 'feat-1' },
      '02': { id: 'w1::a.worktrees/02', path: 'a.worktrees/02', name: '02', head }
    }
    assert.deepEqual(withWt.repos[0]!.worktrees, order.slice(1).map((name) => rows[name!]))

    // A worktree works by its id as a repo does, and can be the active repo.
    let status = await worker.request('scm.status', { workspaceId: 'w1::a.worktrees/01' })
    assert.equal(status.branch, 'feat-1')
    assert.deepEqual(status.changes.map((e) => e.path), ['f.txt'])
    assert.equal((await worker.request('scm.status', { workspaceId: 'w1::a@far' })).branch, 'far')
    const reply = await worker.request('scm.setActiveRepo', { workspaceId: 'w1::a.worktrees/01' })
    assert.deepEqual([reply.active, reply.id], ['a.worktrees/01', 'w1::a.worktrees/01'])
    assert.equal((await worker.request('scm.repos', { workspaceId: 'w1', summary: false })).active, 'a.worktrees/01')

    // A diff tab of a worktree inside the workspace folder opens by its path there.
    const hash = sh(a, 'rev-parse', 'HEAD').trim()
    await worker.request('scm.commitDiffOpen', { workspaceId: 'w1::a.worktrees/01', hash, path: 'f.txt' })
    const [open] = host.callsOf('editor.open') as { workspaceId: string; path: string }[]
    assert.equal(open!.workspaceId, 'w1')
    assert.ok(open!.path.startsWith('a.worktrees/01/'), open!.path)

    // A path that is neither a repo nor a worktree of one is refused.
    await assert.rejects(worker.request('scm.status', { workspaceId: 'w1::a.worktrees' }), invalidParams)
    await assert.rejects(worker.request('scm.status', { workspaceId: 'w1::a@nope' }), invalidParams)
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('scm.repos with worktrees: true gives the upstream of a worktree branch, and scm.log reads both as refs (D37)', async () => {
  const base = mkdtempSync(join(tmpdir(), 'scm-wt-upstream-'))
  try {
    const ws = join(base, 'ws')
    const a = join(ws, 'a')
    nestedRepo(a, 'main')
    const remote = join(base, 'remote.git')
    sh(base, 'init', '-q', '--bare', remote)
    sh(a, 'remote', 'add', 'origin', remote)
    // `feat-1` tracks `origin/feat-1`, which is one commit ahead of it.
    const wt1 = join(ws, 'a.worktrees', '01')
    sh(a, 'worktree', 'add', '-q', '-b', 'feat-1', wt1)
    writeFileSync(join(wt1, 'g.txt'), 'two\n')
    sh(wt1, 'add', 'g.txt')
    sh(wt1, 'commit', '-q', '-m', 'pushed')
    sh(wt1, 'push', '-q', '-u', 'origin', 'feat-1')
    sh(wt1, 'reset', '-q', '--hard', 'HEAD~1')
    // A branch with no upstream, and a detached HEAD.
    sh(a, 'worktree', 'add', '-q', '-b', 'feat-2', join(ws, 'a.worktrees', '02'))
    sh(a, 'worktree', 'add', '-q', '--detach', join(ws, 'a.worktrees', '03'))
    const worker = await mountWorker(main, { host: activeHost(ws) })

    const reply = await worker.request('scm.repos', { workspaceId: 'w1', summary: false, worktrees: true })
    const by = Object.fromEntries((reply.repos[0]!.worktrees || []).map((w) => [w.name, w]))
    assert.equal(by['01']!.upstream, 'origin/feat-1')
    assert.equal(by['02']!.branch, 'feat-2')
    assert.equal('upstream' in by['02']!, false)
    assert.equal(by['03']!.branch, undefined)
    assert.equal('upstream' in by['03']!, false)

    // The graph's worktree filter sends the branch and its upstream: the commit only the upstream has shows too.
    const subjects = async (refs: string[]) =>
      (await worker.request('scm.log', { workspaceId: 'w1::a', limit: 30, skip: 0, all: false, refs })).commits.map((c) => c.subject)
    assert.deepEqual(await subjects(['feat-1']), ['init'])
    assert.deepEqual(await subjects(['feat-1', 'origin/feat-1']), ['pushed', 'init'])
    await worker.deactivate()
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
