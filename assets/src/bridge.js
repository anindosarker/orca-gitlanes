// The `orca` object that the two plugin pages (editor/atlas-view.html and panel/index.html) need, answered from the
// made-up data of demo-data.mjs instead of the plugin's worker.
//
// window.html loads this file twice over: once for itself, where it defines `GitLanesDemo.createWorker`, and once in
// each frame before the page's own script, where it fixes the clock and sets `window.orca` to the frame's bridge.
// test/editor.smoke.mjs and test/panel.smoke.mjs show each call the pages make.
;(function () {
  'use strict'

  if (window.parent === window) {
    window.GitLanesDemo = { createWorker }
    return
  }

  const demo = window.parent.GitLanesDemo
  const role = document.currentScript && document.currentScript.dataset.role

  // The fixed clock: Date.now() and new Date() give the time of the data, 2026-06-15T10:00:00Z, on every render.
  const RealDate = window.Date
  const now = demo.worker.now
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(now)
      else super(...args)
    }
    static now() { return now }
  }
  window.Date = FixedDate

  window.orca = demo.worker.connect(window, role)

  /* ---------- the worker, in the window that holds the frames ---------- */
  function createWorker(D, options) {
    const ws = D.WORKSPACE
    const store = Object.assign({}, options.store || {})
    let active = typeof options.active === 'string' ? options.active : ''
    const events = []
    const storageFns = []
    // Pages of `scm.log` past the first one wait here while `holdMore` is on (the "Loading commits…" frame).
    let holdMore = false
    const held = []

    const repoId = (path) => (path ? `${ws.id}::${path}` : ws.id)
    const pathOf = (id) => {
      if (id === ws.id) return ''
      if (typeof id === 'string' && id.startsWith(ws.id + '::')) return id.slice(ws.id.length + 2)
      return null
    }
    // A linked worktree outside the workspace folder has the path `<repo path>@<folder name>`, as the worker gives it;
    // its history is the one of its repo.
    const repoPathOf = (path) => (path.includes('@') ? path.slice(0, path.indexOf('@')) : path)
    const repoOf = (path) => D.REPOS.find((r) => r.path === repoPathOf(path)) || D.REPOS[0]
    const known = (path) => D.REPOS.some((r) => r.path === path) || D.linkedWorktrees(repoPathOf(path)).some((w) => `${repoPathOf(path)}@${w.name}` === path)
    /** The linked worktrees of a repo as `scm.repos` lists them under the repo (D21, D33). */
    const repoWorktrees = (path) => D.linkedWorktrees(path).map((w) => ({
      id: repoId(`${path}@${w.name}`), path: `${path}@${w.name}`, name: w.name, head: w.head.slice(0, 7), ...(w.branch ? { branch: w.branch } : {})
    }))
    /** The main checkout and the linked worktrees of a repo as `scm.log` gives them with `worktrees: true` (D26). */
    const graphWorktrees = (path) => [{ path: ws.path + (path ? '/' + path : ''), name: path ? repoOf(path).name : ws.folder, branch: 'main', head: D.history(path).head, detached: false, isMain: true }]
      .concat(D.linkedWorktrees(path).map((w) => ({ path: w.path, name: w.name, branch: w.branch, head: w.head, detached: w.detached, isMain: false })))
    const entries = () => D.REPOS.map((r) => ({ id: repoId(r.path), path: r.path, name: r.name, isRoot: r.path === '' }))
    const activeReply = () => ({ workspaceId: ws.id, active, id: repoId(active), repos: entries(), truncated: false })

    function post(name, payload) {
      for (const l of events) if (l.name === name) setTimeout(() => l.fn(l.clone(payload)), 0)
    }
    function setActive(path) {
      if (path === active) return
      active = path
      store['active:' + ws.id] = path
      post('scm.activeRepoChanged', { workspaceId: ws.id, active: path, id: repoId(path) })
    }

    /** A label of the data as `scm.history` and `scm.commitInfo` give it: `{ id, name, category }`. */
    function refObject([text, kind]) {
      const name = text.replace(/^HEAD -> /, '').replace(/^tag: /, '')
      if (kind === 'remote') return { id: 'refs/remotes/' + name, name, category: 'remote branches' }
      if (kind === 'tag') return { id: 'refs/tags/' + name, name, category: 'tags' }
      return { id: 'refs/heads/' + name, name, category: 'branches' }
    }
    const logItem = (c) => ({
      hash: c.hash, short: c.hash.slice(0, 7), author: c.author, date: D.relative(c.timestamp), subject: c.subject,
      refs: c.labels.map(([text]) => text), refKinds: c.labels.map(([, kind]) => kind), parents: c.parents.slice()
    })
    const historyItem = (c) => ({
      hash: c.hash, short: c.hash.slice(0, 7), author: c.author, email: c.email, timestamp: c.timestamp, parents: c.parents.slice(),
      refs: c.labels.map(refObject), subject: c.subject, message: c.body ? `${c.subject}\n\n${c.body}` : c.subject
    })
    const commitOf = (path, hash) => {
      const c = D.history(path).byHash.get(hash)
      if (!c) throw new Error('Commit not found.')
      return c
    }

    /** The commits `scm.log` walks: every ref, HEAD and its upstream, or the refs of the filter. */
    function logList(path, { all, refs }) {
      if (Array.isArray(refs) && refs.length) return D.reachable(path, refs.map((r) => D.resolveRef(path, r)).filter(Boolean))
      if (all === false) return D.reachable(path, [D.history(path).head])
      return D.history(path).list
    }

    const handlers = {
      'scm.context': () => ({ workspaceId: ws.id, name: ws.worktree, repo: ws.folder, rootIsRepo: true }),
      'scm.repos': (path, input) => {
        if (typeof input.active === 'string' && D.REPOS.some((r) => r.path === input.active)) setActive(input.active)
        const repos = entries().map((e) => (input.summary === false ? e : { ...e, branch: 'main', changes: D.status(e.path).changes.length }))
          .map((e) => (input.worktrees === true ? { ...e, worktrees: repoWorktrees(e.path) } : e))
        return { repos, truncated: false, active }
      },
      'scm.activeRepo': () => activeReply(),
      'scm.setActiveRepo': (path) => {
        if (!known(path)) throw new Error('Unknown repository.')
        setActive(path)
        return activeReply()
      },
      'scm.status': (path) => D.status(path),
      'scm.branches': (path) => ({ branches: D.refsOf(path).branches.map((name) => ({ name, current: name === 'main' })) }),
      'scm.refs': (path) => ({ remotes: ['origin'], remoteBranches: D.refsOf(path).remoteBranches.slice(), tags: D.refsOf(path).tags.slice() }),
      'scm.log': (path, input) => {
        const list = logList(path, input)
        const skip = Math.max(Math.trunc(input.skip) || 0, 0)
        const limit = Math.min(Math.max(Math.trunc(input.limit) || 30, 1), 500)
        // As the worker: the lanes of a later page are laid out over the whole list above it.
        const shown = list.slice(0, skip + limit)
        const graph = D.layoutGraph(shown).slice(skip)
        const reply = { commits: shown.slice(skip).map(logItem), graph, ...(input.worktrees === true ? { worktrees: graphWorktrees(path) } : {}) }
        if (skip > 0 && holdMore) return new Promise((done) => held.push(() => done(reply)))
        return reply
      },
      'scm.history': (path, input) => {
        const list = D.reachable(path, [D.history(path).head])
        const limit = Math.max(Math.trunc(input.limit) || 50, 1)
        const shown = list.slice(0, limit)
        return {
          items: shown.map(historyItem), graph: D.layoutGraph(shown),
          currentRef: { id: 'refs/heads/main', name: 'main', category: 'branches' },
          remoteRef: { id: 'refs/remotes/origin/main', name: 'origin/main', category: 'remote branches' },
          incoming: 0, outgoing: 0, mergeBase: shown[0] ? shown[0].hash : null, hasMore: list.length > limit,
          outgoingHashes: [], incomingHashes: [], fetchedAt: Math.floor(D.NOW / 1000) - 600,
          remoteName: 'origin', provider: 'GitHub', hasUpstream: true, upstreamMissing: false
        }
      },
      'scm.commitInfo': (path, input) => historyItem(commitOf(path, input.hash)),
      'scm.commitFiles': (path, input) => ({ files: D.commitFiles(path, input.hash) }),
      'scm.commitFileDiff': (path, input) => ({ text: D.commitFileDiff(path, input.hash, input.path), truncated: false }),
      'scm.stashes': () => ({ stashes: [] }),
      // The main checkout, which Orca shows, then the linked worktrees of the repo, which no Orca workspace opens.
      'scm.worktrees': (path) => ({
        worktrees: [{ path: ws.path + (path ? '/' + path : ''), name: ws.worktree, branch: 'main', head: D.history(path).head.slice(0, 7), detached: false, locked: false, isMain: true, isCurrent: true, workspaceId: ws.id, changes: D.status(path).changes.length }]
          .concat(D.linkedWorktrees(path).map((w) => ({ ...w, branch: w.branch, head: w.head.slice(0, 7), locked: false, isMain: false, isCurrent: false, workspaceId: null })))
      }),
      'scm.prCurrent': (path) => ({ supported: true, repo: 'acme/' + repoOf(path).name, head: 'main', pr: null, canCreate: false }),
      'scm.prList': (path) => ({ repo: 'acme/' + repoOf(path).name, prs: [], hasMore: false }),
      'scm.generateInfo': () => ({ provider: 'copilot', label: 'GitHub Copilot' }),
      'scm.avatars': () => ({ avatars: {} }),
      'scm.searchCommits': () => ({ items: [], hasMore: false }),
      'scm.diff': () => ({ text: '', truncated: false }),
      'scm.hunks': () => ({ hunks: [] }),
      'scm.exploreBranches': () => ({ branches: [] }),
      'scm.exploreRemotes': () => ({ remotes: [] }),
      'scm.exploreTags': () => ({ tags: [] }),
      'scm.exploreContributors': () => ({ contributors: [] }),
      'scm.listFiles': () => ({ files: [] })
    }

    /** The `orca` object of one frame. Every answer is copied into the frame, so it holds only its own objects. */
    function connect(win, role) {
      const clone = (v) => (v === undefined ? v : win.JSON.parse(JSON.stringify(v)))
      const answer = (fn) => new win.Promise((done, fail) => {
        Promise.resolve().then(fn).then((v) => done(clone(v)), (e) => fail(new win.Error(e && e.message ? e.message : String(e))))
      })
      const dispose = () => ({ dispose() {} })
      return {
        locale: 'en-US',
        document: {
          onDidChange(fn) {
            if (role === 'editor') {
              const text = JSON.stringify({ v: 1, workspaceId: ws.id, kind: 'graph' })
              setTimeout(() => fn(clone({ version: 1, readOnly: true, content: { kind: 'text', text } })), 0)
            }
            return dispose()
          }
        },
        storage: {
          get: (key) => answer(() => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null)),
          set: (key, value) => answer(() => {
            store[key] = value
            for (const l of storageFns) setTimeout(() => l.fn(l.clone({ key })), 0)
            return null
          }),
          onDidChange(fn) {
            storageFns.push({ fn, clone })
            return dispose()
          }
        },
        settings: {
          get: (key) => answer(() => (key === 'uiLanguage' ? 'en' : null)),
          onDidChange: () => dispose()
        },
        shell: { openExternal: () => answer(() => ({ opened: true })) },
        plugin: {
          request: (name, input) => answer(() => {
            const args = input || {}
            const path = pathOf(args.workspaceId)
            const h = handlers[name]
            // A request the demo does not know: an empty answer, never an error text on the page.
            if (!h) return {}
            const p = path === null ? '' : path
            // A worktree of a repo reads the data of its repo; only the pick keeps the worktree's own path.
            return h(name === 'scm.setActiveRepo' ? p : repoPathOf(p), args)
          }),
          on(name, fn) {
            events.push({ name, fn, clone })
            return dispose()
          }
        }
      }
    }

    return {
      now: D.NOW,
      connect,
      get active() { return active },
      /** While on, a page of `scm.log` past the first one waits: the list shows "Loading commits…". */
      holdMore(on) {
        holdMore = on
        if (!on) held.splice(0).forEach((go) => go())
      }
    }
  }
})()
