// Drives editor/commit-diff.html in jsdom against a mocked `orca` bridge and a stub document.
// Run it with `npm run test:panel` (it follows the panel test).
import { JSDOM, VirtualConsole } from 'jsdom'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../editor/atlas-view.html', import.meta.url), 'utf8')
const errors = []
const check = (cond, msg) => { if (!cond) errors.push('FAILED: ' + msg) }
const tick = () => new Promise((r) => setTimeout(r, 30))
const HASH = 'a'.repeat(40)

const diffText = [
  'diff --git a/src/a.ts b/src/a.ts', 'index 1..2 100644', '--- a/src/a.ts', '+++ b/src/a.ts',
  '@@ -10,5 +10,6 @@ function f()',
  ' keep one', '-const price = 10', '+const price = 12', '+const extra = 1', ' keep two',
  '\\ No newline at end of file'
].join('\n') + '\n'

function mount({ stubText, path = null, files = [], diffs = {}, extra = {}, lang, store = {} }) {
  const calls = []
  // orca.storage: `store` holds the stored values; a write tells every onDidChange listener, as Orca does.
  const storeFns = []
  const settingFns = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', (e) => errors.push(String(e.detail || e.message)))
  let onDoc
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.scrollTo = () => {}
      w.Element.prototype.scrollIntoView = function () { calls.push(['scrollIntoView', this.id]) }
      w.orca = {
        document: { onDidChange: (fn) => { onDoc = fn; return { dispose() {} } } },
        storage: {
          get: async (k) => (Object.hasOwn(store, k) ? store[k] : null),
          set: async (k, v) => { calls.push(['storage.set', k, v]); store[k] = v; setTimeout(() => storeFns.forEach((f) => f({ key: k })), 0) },
          onDidChange: (fn) => { storeFns.push(fn); return { dispose() {} } }
        },
        // orca.settings: a write tells every onDidChange listener, as Orca's Settings page does.
        settings: lang ? {
          get: async (k) => (k === 'uiLanguage' ? lang : null),
          set: async (k, v) => { calls.push(['settings.set', k, v]); if (k === 'uiLanguage') lang = v; setTimeout(() => settingFns.forEach((f) => f({ key: k, value: v })), 0) },
          onDidChange: (fn) => { settingFns.push(fn); return { dispose() {} } }
        } : undefined,
        plugin: {
          request: async (name, input) => {
            if (input && JSON.stringify(input, (k, v) => (v === undefined ? '__undefined__' : v)).includes('__undefined__')) errors.push('FAILED: request ' + name + ' carries undefined, which Orca rejects')
            calls.push([name, input])
            if (extra[name]) return extra[name](input)
            if (name === 'scm.commitInfo') return { hash: HASH, short: 'aaaaaaa', subject: 'Fix <i>price</i>', message: 'Fix <i>price</i>\n\nLonger body', author: 'Ada', email: 'a@x.io', timestamp: 1700000000, parents: ['b'.repeat(40)], refs: [] }
            if (name === 'scm.commitFiles') return { files }
            if (name === 'scm.commitFileDiff') { if (input.path === 'boom.ts') throw new Error('git exploded'); return diffs[input.path] ?? { text: diffText, truncated: false } }
            throw new Error('unexpected ' + name)
          }
        }
      }
    }
  })
  const w = dom.window
  return {
    w, d: w.document, calls, store,
    /** Another tab (or the worker) writes a stored value. */
    stored: async (k, v) => { store[k] = v; storeFns.forEach((f) => f({ key: k })); await tick(); await tick() },
    open: async (text) => { onDoc({ version: 1, readOnly: true, content: { kind: 'text', text } }); await tick(); await tick(); await tick() },
    click: async (sel, n = 0) => { const el = w.document.querySelectorAll(sel)[n]; if (!el) { errors.push('missing: ' + sel); return } el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick(); await tick() },
    /** Picks an item of a menu of the Commit Graph top bar (D32): opens the menu that holds it first, as a person does.
     *  The layout, the diff and the language are in the Settings menu; the scope and the Refs list in the branches menu. */
    menu: async (sel) => {
      const settings = /graphRefLayout|graphDiffMode|graphLang/.test(sel)
      const btn = w.document.getElementById(settings ? 'graphSettingsBtn' : 'graphBranchBtn')
      if (!btn) { errors.push('missing menu button for: ' + sel); return }
      if (!w.document.getElementById(settings ? 'graphSettingsMenu' : 'graphBranchMenu')) { btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick(); await tick() }
      const el = w.document.querySelector(sel)
      if (!el) { errors.push('missing in the menu: ' + sel); return }
      el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick(); await tick()
    }
  }
}

const files = [
  { path: 'src/a.ts', status: 'M', added: 2, removed: 1 },
  { path: 'src/b.ts', status: 'R', oldPath: 'src/old.ts', added: 0, removed: 0 },
  { path: 'img.png', status: 'A' }
]
const stub = (path) => JSON.stringify({ v: 1, workspaceId: 'w1', hash: HASH, path })

// ---- all files (Open all changes together) ----
{
  const t = mount({ files, diffs: { 'img.png': { text: 'Binary files /dev/null and b/img.png differ\n', truncated: false } } })
  await t.open(stub(null))
  const { d } = t
  check(d.querySelector('.subject').textContent === 'Fix <i>price</i>' && d.querySelector('.subject i') === null, 'subject shown and escaped')
  check(d.querySelector('.meta').textContent.includes('Ada') && d.querySelector('.hash').textContent === 'aaaaaaa', 'author and short hash shown')
  check(d.querySelector('.body').textContent === 'Longer body', 'message body shown without repeating the subject')
  check(d.querySelectorAll('.file').length === 3, 'a section per file')
  check(d.querySelector('.sum').textContent.replace(/\s+/g, ' ').includes('3 files changed +2 −1'), 'summary totals: ' + d.querySelector('.sum').textContent)
  check([...d.querySelectorAll('.file')].every((f) => !f.classList.contains('collapsed')), 'every file is open when no path is given')
  check(d.querySelector('#f1 .path').textContent === 'src/old.ts → src/b.ts', 'a rename shows old and new path')

  // split view: the removed and added line sit on one row; context lines appear on both sides
  const rows = [...d.querySelectorAll('#f0 table.split tr:not(.hunk):not(.meta)')]
  check(rows.length === 4, 'split view aligns -/+ runs into rows (keep, pair, extra add, keep): ' + rows.length)
  const pair = rows[1]
  const cells = pair.querySelectorAll('td')
  check(cells[0].textContent === '11' && cells[1].textContent === 'const price = 10', 'left side holds the removed line with its number')
  check(cells[2].textContent === '11' && cells[3].textContent === 'const price = 12', 'right side holds the added line with its number')
  check(pair.querySelector('mark.d').textContent === '0' && pair.querySelector('mark.a').textContent === '2', 'intra-line highlight marks only the changed characters')
  check(rows[2].querySelector('td.code.empty') !== null && rows[2].querySelectorAll('td')[3].textContent === 'const extra = 1', 'an unpaired addition leaves the left side empty')
  check(rows[0].querySelectorAll('td')[0].textContent === '10' && rows[0].querySelectorAll('td')[2].textContent === '10', 'context line numbered on both sides')
  check(d.querySelector('#f0 tr.meta') !== null, 'no-newline marker kept')
  check(d.querySelector('#f2 .note').textContent.includes('No textual changes'), 'binary file explained')

  // inline mode
  await t.click('[data-mode="inline"]')
  check(d.querySelector('#f0 table.inline') !== null && d.querySelectorAll('#f0 table.inline tr:not(.hunk):not(.meta)').length === 5, 'inline view lists every line once')
  check(t.calls.some(([n, k, v]) => n === 'storage.set' && k === 'diffMode' && v === 'inline'), 'mode is remembered')
  const inlineAdd = d.querySelector('#f0 table.inline td.code.add')
  check(inlineAdd && inlineAdd.textContent === 'const price = 12', 'inline shows the added line')
  await t.click('[data-mode="split"]')
  check(d.querySelector('#f0 table.split') !== null, 'back to split')
}

// ---- opened on one file: others stay collapsed and unloaded ----
{
  const t = mount({ files })
  await t.open(stub('src/b.ts'))
  const { d } = t
  check(d.querySelector('#f1').classList.contains('collapsed') === false, 'the requested file is open')
  check(d.querySelector('#f0').classList.contains('collapsed') && d.querySelector('#f2').classList.contains('collapsed'), 'the other files are collapsed')
  const loaded = t.calls.filter(([n]) => n === 'scm.commitFileDiff').map(([, i]) => i.path)
  check(loaded.length === 1 && loaded[0] === 'src/b.ts', 'only the requested file is fetched up front: ' + loaded.join(','))
  check(t.calls.some(([n, id]) => n === 'scrollIntoView' && id === 'f1'), 'scrolls to the requested file')
  await t.click('#f0 .file-h')
  check(!d.querySelector('#f0').classList.contains('collapsed') && d.querySelector('#f0 table.diff') !== null, 'expanding a collapsed file loads its diff')
  await t.click('#f0 .file-h')
  check(d.querySelector('#f0').classList.contains('collapsed'), 'clicking again collapses it')
}

// ---- errors ----
{
  const t = mount({ files: [{ path: 'boom.ts', status: 'M', added: 1, removed: 0 }] })
  await t.open(stub(null))
  check(t.d.querySelector('#f0 .note.err').textContent === 'git exploded', 'a failing file diff shows its error, not a blank')
  await t.open('not json')
  check(t.d.querySelector('.note.err').textContent.includes('not a commit or pull request stub'), 'a bad stub is explained')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', hash: '--output=x', path: null }))
  check(t.d.querySelector('.note.err') !== null, 'a stub with an unsafe hash is refused')
}


// ---- a changed file in the working tree or the index (clicked in the Changes list) ----
{
  const diff = 'diff --git a/src/a.ts b/src/a.ts\nnew file mode 100644\n--- /dev/null\n+++ b/src/a.ts\n@@ -0,0 +1,2 @@\n+one\n+two\n'
  const t = mount({ extra: { 'scm.diff': (i) => ({ text: i.staged ? diff : diff.replace('+two\n', ''), truncated: false }) } })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: true }))
  const { d } = t
  check(d.querySelector('.subject').textContent === 'a.ts' && d.querySelector('.meta').textContent.includes('Staged changes') && d.querySelector('.meta').textContent.includes('src/a.ts'), 'the header names the file and says staged')
  check(t.calls.some(([n, i]) => n === 'scm.diff' && i.path === 'src/a.ts' && i.staged === true) && !t.calls.some(([n]) => n === 'scm.commitInfo' || n === 'scm.commitFiles'), 'it asks for that file\'s diff, staged, and nothing about commits')
  check(d.querySelector('#f0 .st').textContent === 'A' && d.querySelector('#f0 .stat-add').textContent === '+2', 'letter and counts are worked out from the diff itself')
  check(d.querySelector('#f0 table.split') !== null, 'the diff is drawn in the same split view')
  await t.click('[data-act="refresh"]')
  check(t.calls.filter(([n]) => n === 'scm.diff').length === 2, 'Refresh reads the file again')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: '--evil', staged: false }))
  check(t.d.querySelector('.note.err') !== null, 'a path that looks like an option is refused')
}

// ---- comparing a stash with HEAD or the working tree ----
{
  const A = 'c'.repeat(40), B = 'd'.repeat(40)
  const t = mount({ extra: {
    'scm.compareFiles': () => ({ files: [{ path: 'a.ts', status: 'M', added: 1, removed: 1 }] }),
    'scm.compareFileDiff': () => ({ text: diffText, truncated: false })
  } })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'compare', from: A, to: B, fromLabel: 'HEAD', toLabel: 'stash@{0}' }))
  check(t.d.querySelector('.subject').textContent === 'HEAD compared with stash@{0}', 'the title names both sides: ' + t.d.querySelector('.subject')?.textContent)
  check(t.calls.some(([n, i]) => n === 'scm.compareFiles' && i.from === A && i.to === B) && t.calls.some(([n, i]) => n === 'scm.compareFileDiff' && i.path === 'a.ts' && i.from === A && i.to === B), 'files and diffs are read from the two commits')
  const w2 = mount({ extra: { 'scm.compareFiles': () => ({ files: [] }) } })
  await w2.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'compare', from: A, to: null, fromLabel: 'stash@{0}', toLabel: 'Working Tree' }))
  check(w2.calls.some(([n, i]) => n === 'scm.compareFiles' && i.from === A && !('to' in i)), 'no second commit means the working tree (the request leaves `to` out)')
  await w2.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'compare', from: '--output=x', to: null }))
  check(w2.d.querySelector('.note.err') !== null, 'a compare stub with a non-hash side is refused')
}

// ---- staging a hunk or chosen lines from the working-tree diff ----
{
  const text = diffText.replace('\\ No newline at end of file\n', '')
  const hunkList = [{ id: 'h1', header: '@@ -10,5 +10,6 @@ function f()', lines: [] }]
  const applied = []
  const t = mount({ extra: {
    'scm.diff': () => ({ text, truncated: false }),
    'scm.hunks': () => ({ hunks: hunkList }),
    'scm.hunkApply': (i) => { applied.push(i); return {} }
  } })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: false }))
  const { d, w } = t
  // One block here (lines 1-3 of the hunk are a single run of changes): ➜ Revert and + Stage sit in the middle gutter.
  const buttons = [...d.querySelectorAll('td.mid button')].map((x) => x.title)
  check(buttons.join('|') === 'Revert Block|Stage Block', 'the gutter holds Revert and Stage for the block: ' + buttons)
  check(d.querySelectorAll('td.mid .blk').length === 1 && d.querySelector('tr.hunk .blk') === null, 'one button group per change block, none on the hunk header')
  await t.click('[data-bact="stage"]')
  check(applied.length === 1 && applied[0].action === 'stage' && applied[0].path === 'src/a.ts' && applied[0].staged === false && applied[0].edits[0].id === 'h1' && JSON.stringify(applied[0].edits[0].lines) === '[1,2,3]', 'Stage Block stages every line of the block: ' + JSON.stringify(applied[0]))
  check(t.calls.filter(([n]) => n === 'scm.diff').length === 2, 'the diff is read again afterwards')
  await t.click('[data-bact="discard"]')
  check(applied.length === 1 && d.querySelector('[data-bact="discard"]').classList.contains('sure'), 'Revert Block asks for a second click')
  await t.click('[data-bact="discard"]')
  check(applied.length === 2 && applied[1].action === 'discard', 'the second click reverts')

  // Select one added line by its number, then right-click.
  const rows = [...d.querySelectorAll('table.diff tr[data-l]')]
  check(rows.map((r) => r.dataset.l).join('|') === '1,2|3', 'only changed rows carry line indexes (the pair, then the extra add): ' + rows.map((r) => r.dataset.l))
  await t.click('table.diff tr[data-l="3"] td.no')
  const menuAt = async () => { d.querySelector('table.diff tr[data-l="3"] td.code').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })); await tick() }
  await menuAt()
  const labels = [...d.querySelectorAll('#cmenu button')].map((b) => b.textContent)
  check(labels.join('|') === 'Stage Selected Lines|Revert Selected Lines|Copy|Select All', 'right-click menu: ' + labels)
  d.querySelector('[data-cm="stage"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick(); await tick()
  const last = applied[applied.length - 1]
  check(last.action === 'stage' && JSON.stringify(last.edits) === '[{"id":"h1","lines":[3]}]' && d.getElementById('cmenu') === null, 'Stage Selected Lines sends just that line: ' + JSON.stringify(last))
  // A selection that spans the pair and the extra line sends all three indexes, sorted.
  const r = d.createRange(); r.setStartBefore(d.querySelector('tr[data-l="1,2"]')); r.setEndAfter(d.querySelector('tr[data-l="3"]'))
  w.getSelection().removeAllRanges(); w.getSelection().addRange(r)
  await menuAt()
  d.querySelector('[data-cm="discard"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick()
  check(d.getElementById('cmenu') !== null, 'reverting selected lines asks again before acting')
  d.querySelector('[data-cm="discard"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await tick(); await tick()
  const rev = applied[applied.length - 1]
  check(rev.action === 'discard' && JSON.stringify(rev.edits[0].lines) === '[1,2,3]', 'a multi-row selection sends every changed line: ' + JSON.stringify(rev))

  // Two runs of changes split by a context line are two blocks, each with its own buttons and its own lines.
  const two = 'diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,5 +1,5 @@\n-a\n+A\n mid\n-b\n+B\n tail\n'
  const tb = mount({ extra: { 'scm.diff': () => ({ text: two, truncated: false }), 'scm.hunks': () => ({ hunks: [{ id: 'h9', header: '@@ -1,5 +1,5 @@', lines: [] }] }), 'scm.hunkApply': (i) => { applied.push(i); return {} } } })
  await tb.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'f', staged: false }))
  const groups = [...tb.d.querySelectorAll('.blk')]
  check(groups.length === 2, 'two blocks, two button groups: ' + groups.length)
  await tb.click('[data-bact="stage"]', 1)
  check(JSON.stringify(applied[applied.length - 1].edits) === '[{"id":"h9","lines":[3,4]}]', 'the second block stages only its own lines: ' + JSON.stringify(applied[applied.length - 1].edits))
  await tb.click('[data-mode="inline"]')
  check(tb.d.querySelectorAll('table.inline td.mid .blk').length === 2, 'inline view keeps the block buttons')

  // A failed apply is reported and the diff is read again.
  const failing = mount({ extra: { 'scm.diff': () => ({ text, truncated: false }), 'scm.hunks': () => ({ hunks: hunkList }), 'scm.hunkApply': () => { throw new Error('This change was edited since it was shown.') } } })
  await failing.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: false }))
  await failing.click('[data-bact="stage"]')
  check(failing.d.querySelector('.toast.bad')?.textContent.includes('edited since') && failing.calls.filter(([n]) => n === 'scm.diff').length === 2, 'a refused apply says why and refreshes')

  // Staged view: only Unstage; untracked file (no hunks) gets no controls.
  const st = mount({ extra: { 'scm.diff': () => ({ text, truncated: false }), 'scm.hunks': () => ({ hunks: hunkList }), 'scm.hunkApply': (i) => { applied.push(i); return {} } } })
  await st.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: true }))
  check([...st.d.querySelectorAll('td.mid button')].map((b) => b.title).join('|') === 'Unstage Block', 'the staged view offers Unstage only')
  await st.click('[data-bact="unstage"]')
  check(applied[applied.length - 1].action === 'unstage' && applied[applied.length - 1].staged === true, 'Unstage Block unstages')
  const none = mount({ extra: { 'scm.diff': () => ({ text, truncated: false }), 'scm.hunks': () => ({ hunks: [] }) } })
  await none.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'new.txt', staged: false }))
  check(none.d.querySelector('.blk') === null && none.d.querySelector('table.pick') === null, 'a file without hunks (untracked) has no staging controls')
}

// ---- the branch's changes over a base (opened from the create view) ----
{
  const t = mount({ extra: {
    'scm.rangeFiles': () => ({ files: [{ path: 'src/a.ts', status: 'M', added: 1, removed: 1 }, { path: 'b.ts', status: 'A', added: 3, removed: 0 }] }),
    'scm.rangeFileDiff': (i) => ({ text: diffText, truncated: false })
  } })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'range', base: 'develop', path: 'b.ts' }))
  const { d } = t
  check(d.querySelector('.subject').textContent === 'Changes compared with develop', 'the header names the base')
  check(d.querySelectorAll('.file').length === 2 && d.querySelector('#f1').classList.contains('collapsed') === false && d.querySelector('#f0').classList.contains('collapsed'), 'opened on one file: just that one is expanded')
  check(t.calls.some(([n, i]) => n === 'scm.rangeFileDiff' && i.base === 'develop' && i.path === 'b.ts') && !t.calls.some(([n]) => n === 'scm.commitInfo' || n === 'scm.commitFileDiff'), 'it asks for the range, not a commit')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'range', base: '--evil' }))
  check(t.d.querySelector('.note.err') !== null, 'an unsafe base is refused')
}

// ---- a pull request ----
{
  const PR_DIFF = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -3,2 +3,2 @@\n keep\n-const n = 1\n+const n = 2\n'
  const makeDetail = (over = {}) => ({
    pr: { number: 7, title: 'Fix <b>login</b>', url: 'u', state: 'OPEN', draft: true, author: 'ada', head: 'feat/login', base: 'main', updatedAt: '2026-01-02T03:04:05Z', checks: 'failure', review: 'CHANGES_REQUESTED', ...over },
    body: '## Summary\n\nFixes the **login**.\n\n- one\n- [x] two\n\n<!-- template hint -->\n<img src=x onerror="window.pwned=1"> [bad](javascript:alert(1)) [ok](https://github.com/acme) `a<b>`',
    createdAt: '2026-01-01T00:00:00Z', mergeable: 'unknown', additions: 5, deletions: 3,
    files: [{ path: 'src/a.ts', additions: 1, deletions: 1, status: 'M' }, { path: 'img.png', additions: 0, deletions: 0, status: 'A' }, { path: 'gone.ts', additions: 0, deletions: 2, status: 'D' }],
    commits: [{ oid: 'abcdef1234', short: 'abcdef1', subject: 'first change', author: 'ada', date: '2026-01-01T01:00:00Z' }],
    reviews: [
      { author: 'bob', state: 'APPROVED', body: '', at: '2026-01-01T10:00:00Z' },
      { author: 'cy', state: 'CHANGES_REQUESTED', body: 'Please add a test.', at: '2026-01-01T11:00:00Z' },
      { author: 'bob', state: 'COMMENTED', body: 'Nice.', at: '2026-01-01T12:00:00Z' }
    ],
    comments: [],
    checks: [{ name: 'build', state: 'success', url: '' }, { name: 'lint', state: 'failure', url: '' }, { name: 'e2e', state: 'pending', url: '' }],
    labels: ['bug'], reviewers: ['dee']
  })
  const makeTl = (over = {}) => ({
    viewer: 'zed', permission: 'WRITE', canWrite: true, headGone: false, methods: ['merge', 'squash'], deleteBranchOnMerge: false, author: 'ada', createdAt: '2026-01-01T00:00:00Z',
    assignees: ['ada'], milestone: 'v2', reactions: [{ content: 'THUMBS_UP', count: 2 }], truncated: false,
    events: [
      { kind: 'commit', author: 'ada', at: '2026-01-01T01:00:00Z', oid: 'abcdef1234', short: 'abcdef1', subject: 'first change' },
      { kind: 'event', author: 'ada', at: '2026-01-01T02:00:00Z', text: 'marked this pull request as draft' },
      { kind: 'comment', author: 'cy', at: '2026-01-01T03:00:00Z', body: 'Looks **good** to me', reactions: [{ content: 'ROCKET', count: 1 }] },
      { kind: 'review', author: 'bob', at: '2026-01-01T04:00:00Z', state: 'APPROVED', body: '', comments: [{ path: 'src/a.ts', body: 'nit', line: 4 }] },
      { kind: 'event', author: 'zed', at: '2026-01-01T05:00:00Z', text: 'merged commit 02c121d into main' }
    ], ...over
  })
  const ok = () => ({ ok: true })
  const mountPr = (detailOver, tlOver, extra = {}) => {
    const state = { detail: makeDetail(detailOver), tl: makeTl(tlOver), detailCalls: 0 }
    const t = mount({
      extra: {
        'scm.prDetail': () => { state.detailCalls++; return state.detail },
        'scm.prTimeline': () => state.tl,
        'scm.prDiff': () => ({ files: { 'src/a.ts': PR_DIFF }, truncated: false }),
        'scm.prBrowser': () => ({ url: 'https://github.com/acme/app/pull/7' }),
        'scm.prMeta': () => ({ labels: [{ name: 'bug', color: 'd73a4a' }, { name: 'feat', color: '0e8a16' }], users: ['ada', 'bob', 'dee'], milestones: ['v2', 'v3'] }),
        'scm.prRevert': () => ({ number: 99, url: 'https://github.com/acme/app/pull/99' }), 'scm.prDeleteBranch': () => ({ branch: 'feat/login' }), 'scm.copy': () => ({ copied: true }), 'scm.prComment': ok, 'scm.prReview': ok, 'scm.prMerge': ok, 'scm.prSetState': ok, 'scm.prCheckout': () => ({}), 'scm.prEdit': ok, 'scm.openLink': () => ({ opened: true }),
        ...extra
      }
    })
    return Object.assign(t, { s: state })
  }
  const type = async (t, sel, value) => { const el = t.d.querySelector(sel); el.value = value; el.dispatchEvent(new t.w.Event('input', { bubbles: true })); await tick() }
  const called = (t, name) => t.calls.filter(([n]) => n === name)

  const t = mountPr()
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  const { d } = t
  check(d.querySelector('.subject').textContent === 'Fix <b>login</b>' && d.querySelector('.subject b') === null, 'the title is shown, escaped')
  check(d.querySelector('.stat').textContent === 'Draft' && d.querySelector('.stat.draft svg'), 'a draft pull request says Draft, with its icon')
  const line = [...d.querySelectorAll('.stline .meta-line > span')].map((x) => x.textContent).join(' ').replace(/\s+/g, ' ')
  check(/^#7 · \w*ada opened .+ · 1 comment$/.test(line), 'Orca\'s header line: "#7 · author opened … · N comments": ' + line)
  check(d.querySelector('.titlerow [data-act="copyLink"]') !== null, 'a copy button sits beside the title')
  await t.click('.titlerow [data-act="copyLink"]')
  check(called(t, 'scm.copy')[0]?.[1].text === 'u' && d.querySelector('.toast')?.textContent === 'Link copied' && d.querySelector('.notice') === null, 'it copies the pull request link and says so in a floating notification, not in the page')
  check(d.querySelector('.branches').textContent === 'main ← feat/login', 'base ← head shown: ' + d.querySelector('.branches').textContent)
  const props = d.querySelector('.props').textContent
  check(props.includes('bob') && props.includes('cy') && props.includes('dee') && props.includes('waiting'), 'reviewers: verdicts and who is awaited: ' + props)
  check(props.includes('bug') && props.includes('v2') && props.includes('ada') && props.includes('1 passed, 1 failed (lint), 1 running'), 'labels, milestone, assignees and checks shown')
  check([...d.querySelectorAll('.tabs button')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()).join('|') === 'Conversation 2|Commits 1|Files changed 3', 'three tabs with counts: ' + d.querySelector('.tabs').textContent)
  check(d.querySelectorAll('.file').length === 0 && called(t, 'scm.prDiff').length === 0, 'file changes are not loaded until the Files tab is opened')

  // Markdown is rendered, and nothing in it can run.
  const desc = d.querySelector('.card .md')
  check(desc.querySelector('h2')?.textContent === 'Summary' && desc.querySelector('strong')?.textContent === 'login' && desc.querySelectorAll('li').length === 2, 'the description is rendered as Markdown')
  check(!desc.textContent.includes('template hint'), 'HTML comments from templates are dropped')
  check(d.querySelector('.md img') === null && t.w.pwned === undefined && !d.querySelector('[onerror]'), 'raw HTML in a description is shown as text, never run')
  const links = [...desc.querySelectorAll('a.md-link')]
  check(links.length === 1 && links[0].dataset.href === 'https://github.com/acme' && links[0].getAttribute('href') === '#', 'only https links become links, and none navigates the frame')
  check(desc.querySelector('code')?.textContent === 'a<b>', 'inline code is shown literally')
  check(d.querySelector('.reacts').textContent.includes('👍 2'), 'reactions show')
  await t.click('a.md-link')
  check(called(t, 'scm.openLink')[0]?.[1].url === 'https://github.com/acme', 'a link opens through the worker')

  // Timeline entries, like GitHub's.
  const tlText = d.querySelector('.timeline').textContent
  check(d.querySelectorAll('.timeline .row.commit').length === 1 && tlText.includes('first change') && tlText.includes('abcdef1'), 'commits appear in the timeline with subject and hash')
  await t.click('.timeline .row.commit')
  check(called(t, 'scm.commitDiffOpen').some(([, i]) => i.hash === 'abcdef1234'), 'clicking a commit in the conversation opens its full diff')
  check(tlText.includes('ada marked this pull request as draft') && tlText.includes('zed merged commit 02c121d into main'), 'events read as sentences')
  check(tlText.includes('Looks good to me') && d.querySelector('.timeline .card .md strong')?.textContent === 'good', 'comments render Markdown')
  check(tlText.includes('approved these changes') && tlText.includes('src/a.ts:4') && tlText.includes('nit'), 'reviews show their verdict and line comments')
  check(d.querySelector('.card-h .av.ini') !== null, 'people without a photo get a colored initial')

  // Commits tab.
  await t.click('[data-tab="commits"]')
  check(d.querySelectorAll('.row.commit').length === 1 && d.querySelector('.row.commit').textContent.includes('abcdef1'), 'the Commits tab lists the commits')
  await t.click('.row.commit')
  check(called(t, 'scm.commitDiffOpen').some(([, i]) => i.hash === 'abcdef1234'), 'clicking a commit in the Commits tab opens its full diff')

  // Files tab: loads on demand, split from one whole-PR diff.
  await t.click('[data-tab="files"]')
  await tick(); await tick()
  check(d.querySelectorAll('.file').length === 3 && d.querySelector('.sum').textContent.replace(/\s+/g, ' ').includes('3 files changed +1 −3'), 'files and totals come from the pull request')
  check(d.querySelector('#f0 table.split') !== null && d.querySelector('#f0 .stat-add') !== null, 'the file diff is shown, split from the whole-PR diff')
  check(d.querySelector('#f0').classList.contains('collapsed') === false && d.querySelector('#f1').classList.contains('collapsed') && d.querySelector('#f2').classList.contains('collapsed'), 'only the first file is expanded')
  check(d.querySelector('#expandAll') !== null && !d.querySelector('#expandAll').checked, 'Expand all is offered, unchecked')
  await t.click('#f1 .file-h')
  check(d.querySelector('#f1 .note').textContent.includes('No textual changes'), 'a file opened by hand shows its diff (or why it has none)')
  await t.click('#f1 .file-h')
  const all = d.querySelector('#expandAll'); all.checked = true; all.dispatchEvent(new t.w.Event('change', { bubbles: true })); await tick(); await tick()
  check([...d.querySelectorAll('.file')].every((f) => !f.classList.contains('collapsed')) && d.querySelector('#f2 .st').textContent === 'D' && d.querySelector('#expandAll').checked, 'Expand all opens every file, a deleted one marked D')
  const none = d.querySelector('#expandAll'); none.checked = false; none.dispatchEvent(new t.w.Event('change', { bubbles: true })); await tick()
  check([...d.querySelectorAll('.file')].every((f) => f.classList.contains('collapsed')), 'unchecking collapses them all')
  await t.click('#f0 .file-h')
  check(called(t, 'scm.prDiff').length === 1, 'the whole-PR diff is fetched once, not per file')
  await t.click('[data-mode="inline"]')
  check(d.querySelector('#f0 table.inline') !== null, 'inline mode works for pull requests too')
  check(t.calls.every(([n, i]) => n.startsWith('scm.pr') ? i.number === 7 && i.workspaceId === 'w1' : true) && !t.calls.some(([n]) => n === 'scm.commitInfo'), 'requests name the pull request, not a commit')

  await t.click('[data-act="browser"]')
  check(called(t, 'scm.prBrowser').length === 1, '"Open on GitHub" asks the worker to open the page')
  await t.click('[data-act="refresh"]')
  check(t.s.detailCalls === 2 && d.querySelectorAll('.file').length === 3, 'Refresh reloads the pull request and keeps the tab')

  // Comment, with the draft kept across a refresh.
  await t.click('[data-tab="conv"]')
  check(d.querySelector('#commentBtn').disabled, 'Comment is disabled while empty')
  await type(t, '[data-draft="comment"]', 'Thanks **all**')
  check(!d.querySelector('#commentBtn').disabled, 'typing enables Comment')
  await t.click('[data-act="refresh"]')
  check(d.querySelector('[data-draft="comment"]').value === 'Thanks **all**', 'a half-written comment survives a refresh')
  await t.click('#commentBtn')
  check(JSON.stringify(called(t, 'scm.prComment')[0]?.[1]) === JSON.stringify({ workspaceId: 'w1', number: 7, body: 'Thanks **all**' }), 'Comment sends the text')
  check(d.querySelector('[data-draft="comment"]').value === '' && [...d.querySelectorAll('.toast')].at(-1)?.textContent === 'Comment added.' && d.querySelector('.notice') === null, 'the box clears and the result is announced in a toast')

  // Review.
  await t.click('[data-act="reviewToggle"]')
  await type(t, '[data-draft="review"]', 'Needs work')
  const radio = d.querySelector('input[value="request-changes"]')
  radio.checked = true; radio.dispatchEvent(new t.w.Event('change', { bubbles: true }))
  await t.click('[data-act="review"]')
  check(JSON.stringify(called(t, 'scm.prReview')[0]?.[1]) === JSON.stringify({ workspaceId: 'w1', number: 7, event: 'request-changes', body: 'Needs work' }), 'the review is sent with its verdict')

  // Draft: Ready for review; metadata pickers; title.
  await t.click('[data-act="ready"]')
  check(called(t, 'scm.prSetState')[0]?.[1].action === 'ready', 'Ready for review')
  await t.click('[data-pick="labels"]')
  check(called(t, 'scm.prMeta').length === 1 && d.querySelectorAll('.opt').length === 2 && d.querySelector('.opt .tick').textContent === '✓', 'the label picker lists labels, ticking those applied')
  await t.click('[data-opt="feat"]')
  check(JSON.stringify(called(t, 'scm.prEdit')[0]?.[1].addLabels) === '["feat"]', 'choosing a label adds it')
  await t.click('[data-opt="bug"]')
  check(JSON.stringify(called(t, 'scm.prEdit')[1]?.[1].removeLabels) === '["bug"]', 'choosing an applied label removes it')
  await t.click('[data-pickclose]')
  await t.click('[data-pick="assignees"]'); await t.click('[data-opt="bob"]')
  check(JSON.stringify(called(t, 'scm.prEdit')[2]?.[1].addAssignees) === '["bob"]', 'assignees can be added')
  await t.click('[data-pickclose]')
  await t.click('[data-pick="reviewers"]')
  check(![...d.querySelectorAll('.opt')].some((o) => o.dataset.opt === 'ada'), 'the author cannot be asked to review their own pull request')
  await t.click('[data-opt="dee"]')
  check(JSON.stringify(called(t, 'scm.prEdit')[3]?.[1].removeReviewers) === '["dee"]', 'a requested reviewer can be removed')
  await t.click('[data-pickclose]')
  await t.click('[data-pick="milestone"]'); await t.click('[data-opt="v3"]')
  check(called(t, 'scm.prEdit')[4]?.[1].milestone === 'v3', 'milestone can be set')
  await t.click('[data-pickclose]')
  await t.click('[data-act="editTitle"]')
  d.querySelector('#titleInput').value = 'New title'
  await t.click('[data-act="saveTitle"]')
  check(called(t, 'scm.prEdit')[5]?.[1].title === 'New title', 'the title can be edited')
  await t.click('[data-act="editBody"]')
  await type(t, '[data-draft="body"]', 'Rewritten')
  await t.click('[data-act="saveBody"]')
  check(called(t, 'scm.prEdit')[6]?.[1].body === 'Rewritten', 'the description can be edited')

  // Merge: needs a second click, honours the chosen method.
  const m = mountPr({ draft: false, mergeable: 'yes', checks: 'success', review: 'APPROVED' }, { author: 'ada', viewer: 'zed' })
  await m.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  const sel = m.d.querySelector('#mergeMethod')
  sel.value = 'squash'; sel.dispatchEvent(new m.w.Event('change', { bubbles: true }))
  await m.click('[data-act="mergeAsk"]')
  check(called(m, 'scm.prMerge').length === 0 && m.d.querySelector('[data-act="merge"]') !== null, 'merging asks for a second click first')
  await m.click('[data-act="mergeCancel"]')
  await m.click('[data-act="mergeAsk"]')
  await m.click('[data-act="merge"]')
  check(JSON.stringify(called(m, 'scm.prMerge')[0]?.[1]) === JSON.stringify({ workspaceId: 'w1', number: 7, method: 'squash', deleteBranch: false, auto: false, admin: false }), 'merge sends the chosen method')
  await m.click('[data-act="draft"]')
  check(called(m, 'scm.prSetState').at(-1)?.[1].action === 'draft', 'Convert to draft')
  await m.click('[data-act="close"]')
  check(called(m, 'scm.prSetState').at(-1)?.[1].action === 'close', 'Close pull request')

  // The merge box follows what GitHub says about mergeability, in every state.
  const stateBox = async (over, tlOver, mergeState, extra = {}) => {
    const x = mountPr(over, tlOver)
    x.s.detail.mergeState = mergeState; Object.assign(x.s.detail, extra)
    await x.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
    return x
  }
  const clean = await stateBox({ draft: false, checks: 'success' }, { permission: 'WRITE' }, 'CLEAN', { checks: [], mergeable: 'yes' })
  check(clean.d.querySelector('[data-act="mergeAsk"][data-mode="merge"]')?.textContent === 'Merge Pull Request' && clean.d.querySelector('.using') && clean.d.querySelector('#mergeMethod'), 'an open pull request has a Merge Pull Request button, "using method" and a method list')
  check(clean.d.querySelector('[data-act="checkout"]') !== null, 'an open pull request can be checked out')
  const behind = await stateBox({ draft: false }, {}, 'BEHIND', { mergeable: 'yes' })
  await behind.click('[data-act="updateBranch"]')
  check(called(behind, 'scm.prSetState')[0]?.[1].action === 'update' && behind.d.querySelector('[data-act="mergeAsk"]') !== null, 'a branch behind its base offers Update branch, and still merging')
  const blocked = await stateBox({ draft: false }, { permission: 'WRITE' }, 'BLOCKED', { mergeable: 'yes' })
  check(blocked.d.querySelector('[data-act="mergeAsk"][data-mode="merge"]') === null && blocked.d.querySelector('[data-act="mergeAsk"][data-mode="auto"]') !== null && blocked.d.querySelector('[data-mode="admin"]') === null, 'a blocked pull request offers auto-merge, and no admin override without admin rights')
  await blocked.click('[data-mode="auto"]'); await blocked.click('[data-act="merge"][data-mode="auto"]')
  check(called(blocked, 'scm.prMerge')[0]?.[1].auto === true && called(blocked, 'scm.prMerge')[0]?.[1].admin === false, 'auto-merge is requested after confirmation')
  const admin = await stateBox({ draft: false }, { permission: 'ADMIN' }, 'BLOCKED', { mergeable: 'yes' })
  await admin.click('[data-mode="admin"]'); await admin.click('[data-act="merge"][data-mode="admin"]')
  check(called(admin, 'scm.prMerge')[0]?.[1].admin === true, 'an admin can merge past requirements, after confirming')
  const auto = await stateBox({ draft: false }, {}, 'BLOCKED', { mergeable: 'yes', autoMerge: true })
  await auto.click('[data-act="autoOff"]')
  check(called(auto, 'scm.prSetState')[0]?.[1].action === 'autoOff' && auto.d.querySelector('[data-mode="auto"]') === null, 'with auto-merge on, it can be turned off')
  const unstable = await stateBox({ draft: false }, {}, 'UNSTABLE', { mergeable: 'yes' })
  check(unstable.d.querySelector('[data-act="mergeAsk"][data-mode="merge"]') !== null && unstable.d.querySelector('.mb-line.bad'), 'failing checks warn but do not hide Merge')
  const dirty = await stateBox({ draft: false }, {}, 'DIRTY', { mergeable: 'conflicts' })
  check(dirty.d.querySelector('[data-act="mergeAsk"]') === null && dirty.d.body.textContent.includes('conflicts that must be resolved'), 'conflicts hide Merge and say why')
  const draftBox = await stateBox({ draft: true }, {}, 'DRAFT')
  check(draftBox.d.querySelector('[data-act="ready"]') !== null && draftBox.d.querySelector('[data-act="mergeAsk"]') === null && draftBox.d.querySelector('[data-act="close"]') !== null, 'a draft offers Ready for review and Close, not Merge')
  {
    // D38: Checkout asks first, in a question under the button, and asks the worker only on Switch.
    const BODY = 'The files in this folder change. Changes that are not committed stay; git stops if they would be overwritten.'
    const co = mountPr({ draft: false }, { permission: 'WRITE' }, {
      'scm.status': () => ({ branch: 'main', upstream: null, ahead: 0, behind: 0, staged: [], changes: [], conflicts: [] }),
      'scm.activeRepo': () => ({ workspaceId: 'w1', active: '', id: 'w1', repos: [{ id: 'w1', path: '', name: 'demo', isRoot: true }], truncated: false })
    })
    await co.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
    const ask = () => co.d.getElementById('cmenu')
    const key = async (k) => { co.d.activeElement.dispatchEvent(new co.w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await tick() }
    await co.click('[data-act="checkout"]')
    check(called(co, 'scm.prCheckout').length === 0 && ask()?.querySelector('.ask-q')?.textContent === 'Switch demo from main to feat/login?' && ask().textContent.includes(BODY),
      'Checkout of a pull request shows the question first and asks the worker nothing: ' + (ask() ? ask().textContent : 'no question'))
    check(co.d.activeElement === ask()?.querySelector('[data-ask="switch"]') && ask().querySelector('[data-ask="switch"]').textContent === 'Switch' && ask().querySelector('[data-ask="cancel"]')?.textContent === 'Cancel',
      'the question has Switch, focused, and Cancel')
    await co.click('#cmenu [data-ask="cancel"]')
    check(called(co, 'scm.prCheckout').length === 0 && !ask(), 'Cancel closes the question and sends nothing')
    await co.click('[data-act="checkout"]'); await key('Escape')
    check(called(co, 'scm.prCheckout').length === 0 && !ask(), 'Escape closes the question and sends nothing')
    await co.click('[data-act="checkout"]'); await co.click('#cmenu [data-ask="switch"]')
    check(called(co, 'scm.prCheckout').length === 1 && !ask(), 'Switch asks the worker to check the pull request out, once')
  }

  // Someone's own pull request can only be commented on; read-only users cannot merge or edit.
  const own = mountPr({ draft: false }, { author: 'zed', viewer: 'zed' })
  await own.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  await own.click('[data-act="reviewToggle"]')
  check([...own.d.querySelectorAll('input[name="rev"]')].map((r) => r.value).join() === 'comment', 'you cannot approve your own pull request')
  const ro = mountPr({ draft: false, mergeable: 'yes' }, { canWrite: false, permission: 'READ', viewer: 'zed', author: 'ada' })
  await ro.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  check(ro.d.querySelector('[data-act="mergeAsk"]') === null && ro.d.querySelector('[data-pick]') === null && ro.d.querySelector('[data-act="close"]') === null, 'without write access there is no merge, picker or close')

  // Closed and merged states.
  const closed = mountPr({ state: 'CLOSED', draft: false })
  await closed.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  await closed.click('[data-act="reopen"]')
  check(called(closed, 'scm.prSetState')[0]?.[1].action === 'reopen', 'a closed pull request can be reopened')
  const merged = mountPr({ state: 'MERGED', draft: false })
  await merged.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  check(merged.d.querySelector('.stat').textContent === 'Merged' && merged.d.querySelector('.stat.merged') && merged.d.querySelector('[data-act="reopen"]') === null && merged.d.body.textContent.includes('Pull request successfully merged.'), 'a merged pull request says so and cannot be reopened')
  check(!/#(a371f7|8957e5|238636)/i.test(merged.d.documentElement.innerHTML) && merged.d.querySelector('.mergebox.merged') === null, 'no purple or green is used for merged')
  check(merged.d.querySelector('.row.ev .ic svg') !== null && !merged.d.body.textContent.includes('⑂') && merged.d.querySelector('.row.commit .ic svg') !== null, 'rows use drawn icons, not text glyphs')
  // Revert is on the merge row and takes a second click; Delete Branch is only for merged pull requests and also takes two.
  check(merged.d.querySelector('.row.ev [data-act="revertAsk"]') !== null, 'Revert sits on the merge row')
  await merged.click('[data-act="revertAsk"]')
  check(called(merged, 'scm.prRevert').length === 0, 'Revert asks first')
  await merged.click('[data-act="revert"]')
  check(called(merged, 'scm.prRevert').length === 1 && called(merged, 'scm.prOpen')[0]?.[1].number === 99, 'a revert opens the new pull request')
  await merged.click('[data-act="deleteAsk"]')
  check(called(merged, 'scm.prDeleteBranch').length === 0, 'Delete Branch asks first')
  await merged.click('[data-act="deleteBranch"]')
  check(called(merged, 'scm.prDeleteBranch').length === 1, 'Delete Branch deletes after confirmation')
  check(merged.d.querySelector('[data-act="deleteAsk"]') === null && merged.d.body.textContent.includes('branch has been deleted'), 'and the button goes away')
  check(t.d.querySelector('[data-act="deleteAsk"]') === null && closed.d.querySelector('[data-act="deleteAsk"]') === null && closed.d.querySelector('[data-act="revertAsk"]') === null, 'neither Delete Branch nor Revert shows on open or merely closed pull requests')
  const gone = mountPr({ state: 'MERGED', draft: false }, { headGone: true })
  await gone.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  check(gone.d.querySelector('[data-act="deleteAsk"]') === null, 'no Delete Branch when the branch is already gone (or is a fork\'s)')

  check(merged.d.querySelector('[data-act="checkout"]') === null && closed.d.querySelector('[data-act="checkout"]') === null, 'merged and closed pull requests are not checked out from here')

  // A failing action is reported, not swallowed; a failing conversation does not hide the files.
  const bad = mountPr({}, {}, { 'scm.prComment': () => { throw new Error('GitHub said no') } })
  await bad.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  await type(bad, '[data-draft="comment"]', 'x')
  await bad.click('#commentBtn')
  check(bad.d.querySelector('.notice.err')?.textContent === 'GitHub said no' && bad.d.querySelector('[data-draft="comment"]').value === 'x', 'an error is shown and the text is kept')
  const noTl = mountPr({}, {}, { 'scm.prTimeline': () => { throw new Error('missing scope') } })
  await noTl.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 7 }))
  check(noTl.d.querySelector('.note.err').textContent.includes('missing scope') && noTl.d.querySelector('.subject') !== null, 'a conversation that fails to load is explained, the rest still works')

  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: 0 }))
  check(t.d.querySelector('.note.err') !== null, 'a pull request stub with a bad number is refused')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'pr', number: '7; rm' }))
  check(t.d.querySelector('.note.err') !== null, 'and so is a non-numeric one')
}

// ---- GitLanes: File Blame & File History view ----
{
  const prevHash = 'b'.repeat(40)
  const t = mount({
    stubText: JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'blame', path: 'src/a.ts', rev: 'HEAD', tab: 'blame' }),
    extra: {
      'scm.fileBlame': (i) => ({
        path: i.path,
        rev: i.rev === prevHash ? prevHash : HASH,
        truncated: false,
        lines: [
          { line: 1, content: 'const price = 12', hash: i.rev === prevHash ? prevHash : HASH, short: (i.rev === prevHash ? prevHash : HASH).slice(0, 7), author: 'Ada', email: 'a@x.io', timestamp: 1700000000, summary: 'Fix price', previousHash: i.rev === prevHash ? null : prevHash, previousFilename: 'src/a.ts', boundary: false, uncommitted: false, heat: 1 }
        ]
      }),
      'scm.fileHistory': () => ({
        entries: [{ hash: HASH, short: 'aaaaaaa', subject: 'Fix price', author: 'Ada', email: 'a@x.io', timestamp: 1700000000, path: 'src/a.ts', added: 2, removed: 1 }],
        hasMore: false
      }),
      'scm.commitDiffOpen': () => ({ opened: true })
    }
  })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'blame', path: 'src/a.ts', rev: 'HEAD', tab: 'blame' }))
  check(t.d.querySelectorAll('table.blame tr').length === 1, 'File Blame renders annotated code lines with heatmap')
  await t.click('tr[data-act="blameSelect"]')
  check(t.d.querySelector('.blame-card') !== null && t.d.querySelector('[data-act="blameEarlier"]') !== null, 'clicking a line shows the GitLens commit card and Earlier change button')
  await t.click('[data-act="blameEarlier"]')
  check(t.calls.some(([n, i]) => n === 'scm.fileBlame' && i.rev === prevHash), 'Earlier change walks back to the previous commit')
  await t.click('[data-act="blameTab"][data-tab="history"]')
  check(t.d.querySelectorAll('.fh-item').length === 1, 'File History tab lists commits for the file')
  await t.click('.fh-head')
  check(t.d.querySelector('.fh-item table.diff') !== null, 'clicking a file history entry expands its diff in place')
}

// ---- GitLanes: Full-width Commit Graph view ----
{
  const t = mount({
    stubText: JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true, repoName: 'demo' }),
    files: [{ path: 'src/a.ts', status: 'M', added: 2, removed: 1 }],
    extra: {
      'scm.log': () => ({
        commits: [{ hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: ['HEAD -> main'], parents: ['b'.repeat(40)], subject: 'Fix price' }],
        graph: [{ lane: 0, color: 0, top: [], bottom: [], width: 1 }]
      }),
      'scm.searchCommits': () => ({
        items: [{ hash: HASH, short: 'aaaaaaa', author: 'Ada', email: 'a@x.io', timestamp: 1700000000, refs: [], parents: [], subject: 'Fix price' }],
        hasMore: false
      }),
      'scm.commitDiffOpen': () => ({ opened: true }),
      'scm.fileBlameOpen': () => ({ opened: true })
    }
  })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true, repoName: 'demo' }))
  await tick()
  // D27: the tab opens with the details pane closed; a click on the row opens it.
  await t.click('.g-row[data-act="graphSelect"]')
  await tick()
  check(t.d.querySelectorAll('.g-row').length === 1 && t.d.querySelector('.graph-inspector .gi-file') !== null, 'Full Commit Graph shows graph rows beside the commit inspector without replacing the graph')
  check(t.d.querySelector('.gi-diff table.diff') !== null, 'selecting a commit auto-loads its first changed file diff beside the graph')
}

// ---- GitLanes: the Commit Graph list keeps its place (D8) and loads the next commits near its end (D9) ----
{
  // jsdom has no layout: each .g-row is 28 px high at 28 px times its index, and the pane takes `view` for its height.
  function layout(w, view) {
    const rowIndex = (el) => [...el.parentNode.children].filter((c) => c.classList.contains('g-row')).indexOf(el)
    Object.defineProperty(w.HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return this.classList.contains('g-row') ? 28 : 0 } })
    Object.defineProperty(w.HTMLElement.prototype, 'offsetTop', { configurable: true, get() { return this.classList.contains('g-row') ? 28 * rowIndex(this) : 0 } })
    Object.defineProperty(w.Element.prototype, 'clientHeight', { configurable: true, get() { return this.classList.contains('graph-pane') ? view.clientHeight : 0 } })
    Object.defineProperty(w.Element.prototype, 'scrollHeight', { configurable: true, get() { return this.classList.contains('graph-pane') ? 28 * this.querySelectorAll('.g-row').length : 0 } })
  }
  const hex = (i, c) => i.toString(16).padStart(40, c)
  const commitsOf = (n, c = '0') => Array.from({ length: n }, (_, i) => ({ hash: hex(i, c), short: hex(i, c).slice(-7), author: 'Ada', date: '1 hour ago', refs: [], parents: [], subject: 'Commit ' + i }))
  const REPOS = [{ id: 'w1', path: '', name: 'demo', isRoot: true }, { id: 'w1::lib', path: 'lib', name: 'lib', isRoot: false }]
  /** A graph tab over a history of `size` commits; `hold()` keeps the next reply of a list request open until `release()`. */
  function scrollTab({ size = 300, clientHeight = 600, lang } = {}) {
    const view = { clientHeight }
    const tab = { history: commitsOf(size), gate: null }
    const answer = (fn) => (i) => {
      const r = fn(i)
      if (!tab.gate) return r
      return new Promise((res) => { tab.gate.push(() => res(r)) })
    }
    const t = mount({
      files: [{ path: 'src/a.ts', status: 'M', added: 2, removed: 1 }], lang,
      extra: {
        'scm.activeRepo': () => ({ workspaceId: 'w1', active: '', id: 'w1', repos: REPOS, truncated: false }),
        'scm.setActiveRepo': (i) => ({ workspaceId: 'w1', active: 'lib', id: i.workspaceId, repos: REPOS, truncated: false }),
        'scm.log': answer((i) => { const s = i.skip || 0; const commits = tab.history.slice(s, s + Math.min(i.limit, 500)); return { commits, graph: commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 })) } }),
        'scm.searchCommits': answer((i) => { const s = i.skip || 0, n = Math.min(i.limit, 200); return { items: tab.history.slice(s, s + n), hasMore: tab.history.length > s + n } }),
        'scm.commitAction': () => ({}),
        'scm.branches': () => ({ branches: [{ name: 'main' }, { name: 'dev' }] }),
        'scm.refs': () => ({ remoteBranches: [], tags: [] })
      }
    })
    layout(t.w, view)
    const pane = () => t.d.querySelector('.graph-pane')
    const lists = () => t.calls.filter(([n]) => n === 'scm.log' || n === 'scm.searchCommits')
    const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
    return Object.assign(t, {
      tab, view, pane, lists, settle,
      rows: () => t.d.querySelectorAll('.g-row').length,
      openGraph: async () => { await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })); await settle() },
      scrollTo: async (top) => { pane().scrollTop = top; pane().dispatchEvent(new t.w.Event('scroll')); await settle() },
      hold: () => { tab.gate = [] },
      release: async () => { const g = tab.gate || []; tab.gate = null; g.forEach((f) => f()); await settle() },
      more: async () => { await t.click('[data-act="graphMore"]'); await settle() },
      // Cherry-pick from the menu of a row: an action that reads the whole list again and keeps the place.
      reload: async () => {
        t.d.querySelector('.g-row').dispatchEvent(new t.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
        await t.click('#cmenu [data-gcm="cherry-pick"]'); await settle()
      }
    })
  }

  // Load more commits keeps the place.
  let t = scrollTab({ size: 600 })
  await t.openGraph()
  check(t.rows() === 120 && t.lists().length === 1 && t.lists()[0][1].limit === 120, 'a new graph tab loads 120 commits: ' + t.rows())
  t.pane().scrollTop = 280
  let n = t.lists().length
  await t.more()
  check(t.lists().length === n + 1 && t.lists().at(-1)[1].skip === 120 && t.lists().at(-1)[1].limit === 120, 'a click on Load more commits asks scm.log for the next page, skip 120 and limit 120')
  check(t.rows() === 240 && t.pane().scrollTop === 280, 'after Load more commits the list has 240 rows and stays at scrollTop 280: ' + t.pane().scrollTop)
  // One new commit above the row at the top of the view: the row stays at its place in the view.
  t.tab.history = [{ ...commitsOf(1, 'e')[0], subject: 'New' }, ...t.tab.history]
  t.pane().scrollTop = 280
  await t.reload()
  check(t.pane().scrollTop === 308, 'with one new commit above the top row the list moves to scrollTop 308: ' + t.pane().scrollTop)
  // The row at the top of the view is gone (a rewritten history): the old scrollTop stays.
  t.tab.history = commitsOf(600, 'd')
  t.pane().scrollTop = 280
  await t.reload()
  check(t.pane().scrollTop === 280 && t.d.querySelector('.g-row').dataset.hash === hex(0, 'd'), 'with the top row gone the list keeps scrollTop 280: ' + t.pane().scrollTop)
  // A click on a commit row keeps the place after its details have loaded.
  t.pane().scrollTop = 280
  await t.click('.g-row', 12)
  await t.settle()
  check(t.d.querySelector('.g-row.sel')?.dataset.hash === hex(12, 'd') && t.d.querySelector('.gi-diff table.diff') && t.pane().scrollTop === 280, 'a click on a commit row leaves the list at scrollTop 280 after the details load: ' + t.pane().scrollTop)
  t.w.close()

  // A load that shows another list starts at the top with 120 commits; Load more commits after it keeps the place again.
  const toTop = [
    ['Refresh', (x) => x.click('[data-act="graphRefresh"]')],
    ['Current branch', (x) => x.menu('[data-act="graphScope"][data-all="0"]')],
    ['Enter in the search field', async (x) => {
      const q = x.d.getElementById('graphQuery'); q.value = 'Commit'; q.dispatchEvent(new x.w.Event('input', { bubbles: true }))
      q.dispatchEvent(new x.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    }],
    ['a change of the refs filter', async (x) => {
      await x.menu('[data-act="graphRefToggle"]'); await x.settle()
      const box = x.d.querySelector('[data-graph-ref="dev"]'); if (!box) { errors.push('missing refs checkbox'); return }
      box.checked = true; box.dispatchEvent(new x.w.Event('change', { bubbles: true }))
    }],
    ['a pick of another repo', async (x) => { await x.click('#graphRepoPick'); await x.click('.graph-repo-opt', 1) }]
  ]
  for (const [name, act] of toTop) {
    t = scrollTab()
    await t.openGraph()
    await t.more()
    t.pane().scrollTop = 280
    n = t.lists().length
    await act(t)
    await t.settle()
    const last = t.lists().at(-1)
    check(t.lists().length > n && last[1].limit === 120 && t.pane().scrollTop === 0, `${name} asks ${last[0]} with limit 120 and puts the list at scrollTop 0: limit ${last[1].limit}, scrollTop ${t.pane().scrollTop}`)
    if (name === 'a pick of another repo') check(last[1].workspaceId === 'w1::lib', 'the pick of another repo reads the graph of lib')
    t.pane().scrollTop = 280
    n = t.lists().length
    await t.more()
    check(t.lists().length === n + 1 && t.lists().at(-1)[1].skip === 120 && t.lists().at(-1)[1].limit === 120 && t.pane().scrollTop === 280, `after ${name} a click on Load more commits keeps the place again: ` + t.pane().scrollTop)
    t.w.close()
  }

  // The next commits load on a scroll near the end of the list.
  t = scrollTab()
  await t.openGraph()
  n = t.lists().length
  await t.scrollTo(1000)
  check(t.lists().length === n, 'a scroll to scrollTop 1000 of 3360 with a view of 600 asks nothing')
  t.hold()
  await t.scrollTo(2200)
  check(t.lists().length === n + 1 && t.lists().at(-1)[0] === 'scm.log' && t.lists().at(-1)[1].skip === 120 && t.lists().at(-1)[1].limit === 120, 'a scroll to scrollTop 2200 asks scm.log one time for skip 120 and limit 120')
  await t.scrollTo(2700)
  const lastRow = t.pane().lastElementChild
  check(t.lists().length === n + 1, 'a second scroll near the end while the load runs asks nothing')
  check(t.d.querySelectorAll('.g-loading').length === 1 && lastRow?.classList.contains('g-loading') && lastRow.textContent === 'Loading commits…', 'while the load runs the list ends with one Loading commits… row')
  check(!t.d.querySelector('[data-act="graphMore"]'), 'while the load runs the page has no Load more commits button')
  t.pane().scrollTop = 2200
  await t.release()
  check(t.rows() === 240 && !t.d.querySelector('.g-loading') && t.d.querySelector('[data-act="graphMore"]') && t.pane().scrollTop === 2200, 'after the reply the list has 240 rows, the button is back and the list stays at scrollTop 2200: ' + t.pane().scrollTop)
  n = t.lists().length
  await t.more()
  check(t.lists().length === n + 1 && t.lists().at(-1)[1].skip === 240 && t.lists().at(-1)[1].limit === 120 && t.rows() === 300, 'a click on Load more commits still loads the next 120 commits')
  check(!t.d.querySelector('[data-act="graphMore"]'), 'a reply with fewer commits than the limit leaves no Load more commits button')
  n = t.lists().length
  await t.scrollTo(28 * 300 - 600)
  check(t.lists().length === n, 'with no more commits a scroll to the end asks nothing')
  t.w.close()

  // Chinese.
  t = scrollTab({ lang: 'zh-CN' })
  await t.openGraph()
  t.hold()
  await t.scrollTo(2200)
  check(t.d.querySelector('.g-loading')?.textContent === '正在加载提交…', 'with uiLanguage zh-CN the loading row reads 正在加载提交…: ' + t.d.querySelector('.g-loading')?.textContent)
  await t.release()
  t.w.close()

  // A list of search results loads its next commits on a scroll too.
  t = scrollTab()
  await t.openGraph()
  const q = t.d.getElementById('graphQuery'); q.value = 'Commit'; q.dispatchEvent(new t.w.Event('input', { bubbles: true }))
  q.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await t.settle()
  n = t.lists().length
  await t.scrollTo(2200)
  check(t.lists().length === n + 1 && t.lists().at(-1)[0] === 'scm.searchCommits' && t.lists().at(-1)[1].skip === 120 && t.lists().at(-1)[1].limit === 120, 'a scroll near the end of search results asks scm.searchCommits for skip 120 and limit 120')
  t.w.close()

  // A view higher than the list: the list grows with no scroll event.
  t = scrollTab({ clientHeight: 4000 })
  await t.openGraph()
  const skips = t.lists().map(([, i]) => i.skip)
  check(skips[0] === 0 && skips[1] === 120 && skips.filter((l) => l === 120).length === 1, 'a view higher than its list loads the next commits with no scroll event: ' + skips.join(','))
  t.w.close()

  // A hidden pane (no height) never loads by itself.
  t = scrollTab({ clientHeight: 0 })
  await t.openGraph()
  check(t.lists().length === 1, 'a pane with no height loads nothing by itself')
  t.w.close()

  // Past 500 commits (scm.log caps one request at 500): each load asks for the next page with skip and appends it.
  t = scrollTab({ size: 700 })
  await t.openGraph()
  for (let i = 0; i < 8 && t.d.querySelector('[data-act="graphMore"]'); i++) await t.scrollTo(28 * t.rows() - 600)
  const pages = t.lists().map(([, i]) => [i.skip, i.limit])
  check(JSON.stringify(pages) === '[[0,120],[120,120],[240,120],[360,120],[480,120],[600,120]]', 'scrolls past 500 ask scm.log one page of 120 at a time: ' + JSON.stringify(pages))
  const shown = () => [...t.d.querySelectorAll('.g-row')].map((r) => r.dataset.hash)
  check(shown().length === 700 && new Set(shown()).size === 700 && shown().every((h, i) => h === t.tab.history[i].hash), 'after loads past 500 the list holds all 700 commits, each once, in the order of the history: ' + shown().length)
  // The page at skip 600 holds 100 commits for a limit of 120: the end of the history.
  n = t.lists().length
  await t.scrollTo(28 * 700 - 600)
  await t.scrollTo(28 * 700 - 300)
  check(t.lists().length === n && !t.d.querySelector('[data-act="graphMore"]') && !t.d.querySelector('.g-loading'), 'a page with fewer commits than asked ends the loads: a scroll to the end asks nothing')
  // An action that reads the whole list again asks for it in pages of at most 500.
  t.pane().scrollTop = 28 * 550
  n = t.lists().length
  await t.reload()
  const reread = t.lists().slice(n).map(([, i]) => [i.skip, i.limit])
  check(JSON.stringify(reread) === '[[0,500],[500,200]]' && shown().length === 700 && new Set(shown()).size === 700 && t.pane().scrollTop === 28 * 550, 'a reload of a list of 700 asks skip 0 limit 500, then skip 500 limit 200, and keeps the place: ' + JSON.stringify(reread))
  // Refresh after loads past 500 starts at the top with the first page again.
  n = t.lists().length
  await t.click('[data-act="graphRefresh"]'); await t.settle()
  const fresh = t.lists().slice(n)
  check(fresh.length === 1 && fresh[0][1].skip === 0 && fresh[0][1].limit === 120 && t.rows() === 120 && t.pane().scrollTop === 0 && t.d.querySelector('.g-row').dataset.hash === t.tab.history[0].hash, 'a Refresh after loads past 500 asks skip 0 and limit 120 and shows the top of the list: ' + JSON.stringify(fresh.map(([, i]) => [i.skip, i.limit])))
  t.w.close()

  // Search results page past the search cap of 200 the same way.
  t = scrollTab({ size: 700 })
  await t.openGraph()
  const sq = t.d.getElementById('graphQuery'); sq.value = 'Commit'; sq.dispatchEvent(new t.w.Event('input', { bubbles: true }))
  sq.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await t.settle()
  n = t.lists().length
  for (let i = 0; i < 3; i++) await t.scrollTo(28 * t.rows() - 600)
  const sp = t.lists().slice(n).map(([c, i]) => c + ':' + i.skip)
  check(sp.join(',') === 'scm.searchCommits:120,scm.searchCommits:240,scm.searchCommits:360' && shown().length === 480 && new Set(shown()).size === 480, 'search results past 200 load one page at a time with skip: ' + sp.join(','))
  t.w.close()
}

// ---- GitLanes: the commit details pane of the Commit Graph closes with its button and with Escape ----
{
  const H2 = 'b'.repeat(40)
  const graphStub = JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true, repoName: 'demo' })
  const commits = [
    { hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: ['HEAD -> main'], parents: [H2], subject: 'Fix price' },
    { hash: H2, short: 'bbbbbbb', author: 'Bob', date: '2 hours ago', refs: [], parents: [], subject: 'Add cart' }
  ]
  const graphTab = (lang) => mount({
    files: [{ path: 'src/a.ts', status: 'M', added: 2, removed: 1 }], lang,
    extra: {
      'scm.log': () => ({ commits, graph: commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 })) }),
      'scm.commitInfo': (i) => { const c = commits.find((x) => x.hash === i.hash); return { ...c, email: 'a@x.io', timestamp: 1700000000, message: c.subject } },
      'scm.copy': () => ({ copied: true }),
      'scm.commitDiffOpen': () => ({ opened: true }),
      'scm.fileBlameOpen': () => ({ opened: true }),
      'scm.open': () => ({ opened: true })
    }
  })
  const t = graphTab()
  await t.open(graphStub)
  await tick()
  const d = t.d
  const css = d.querySelector('style').textContent
  const closeBtns = () => d.querySelectorAll('.graph-inspector [data-act="graphCloseDetails"]')
  const closed = () => !d.querySelector('.graph-inspector') && !d.querySelector('.g-row.sel') && d.querySelectorAll('.g-row').length === 2
  const esc = async (el = d.body) => { el.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await tick(); await tick() }
  // D27: a tab that opens has the pane closed and no commit selected; a click on a row opens it.
  check(closed() && !d.querySelector('.graph-split .note') && !t.calls.some(([n]) => n === 'scm.commitInfo'), 'a graph tab that opens has no selected row and no details pane after its first load (D27)')
  await t.click('.g-row[data-hash="' + HASH + '"]')
  await tick()
  check(d.querySelector('.g-row.sel')?.dataset.hash === HASH && d.querySelector('.graph-inspector .subject')?.textContent === 'Fix price', 'a click on a row of a tab that opened closed shows the pane with that commit (D27)')
  await t.click('[data-act="graphRefresh"]')
  await tick()
  check(d.querySelector('.g-row.sel')?.dataset.hash === HASH && d.querySelector('.graph-inspector .subject')?.textContent === 'Fix price', 'with the pane open a Refresh keeps it open with that commit (D27)')
  const b = closeBtns()[0]
  check(closeBtns().length === 1 && b.textContent === '' && b.querySelector('svg[data-icon="close"]') !== null && b.title === 'Close details' && b.getAttribute('aria-label') === 'Close details', 'the pane of a selected commit has one close button, the codicon close, with the title and aria-label Close details')

  // D34: the pane has icon buttons with hover titles, no text buttons; each keeps the action of its old text button.
  const pane = d.querySelector('.graph-inspector')
  const iconBtn = (act, n = 0) => pane.querySelectorAll(`[data-act="${act}"]`)[n]
  const isIcon = (el, icon, label) => !!el && el.classList.contains('gi-ib') && el.textContent.trim() === '' &&
    el.querySelector(`svg[data-icon="${icon}"], svg[data-file-icon="${icon}"]`) !== null && el.title === label && el.getAttribute('aria-label') === label
  const sha = iconBtn('copySha'), msg = iconBtn('copyCommitMsg'), tab = iconBtn('graphOpenCommitTab')
  check(isIcon(sha, 'copy', 'Copy SHA') && sha.closest('.gi-sha')?.querySelector('.hash')?.textContent === 'aaaaaaa', 'Copy SHA is the codicon copy beside the short hash, with its title and aria-label (D34)')
  check(isIcon(msg, 'copy', 'Copy Commit Message') && msg.closest('.gi-title')?.querySelector('.subject')?.textContent === 'Fix price', 'Copy Commit Message is the codicon copy beside the title, with its title and aria-label (D34)')
  check(isIcon(tab, 'link-external', 'Open in Tab') && tab.closest('.gi-tools')?.querySelector('[data-act="graphCloseDetails"]') === b, 'Open in Tab is the codicon link-external beside the close button (D34)')
  const parent = pane.querySelector('[data-act="graphSelect"]')
  const textBtns = [...pane.querySelectorAll('button')].filter((x) => x.textContent.trim() !== '' && x !== parent && !x.closest('.seg'))
  check(textBtns.length === 0, 'the pane has no text buttons but the parent chips (D34): ' + textBtns.map((x) => x.textContent.trim()).join(', '))
  check(parent?.classList.contains('hash') && parent.textContent === 'bbbbbbb', 'a parent hash stays a chip (D34)')
  const fileRow = pane.querySelector('.gi-file')
  check(fileRow.querySelector('.gi-ficon svg[data-file-icon="file"]') !== null && fileRow.lastElementChild.matches('.letter') && fileRow.lastElementChild.textContent === 'M' &&
    isIcon(fileRow.querySelector('[data-act="openFile"]'), 'open', 'Open File') && isIcon(fileRow.querySelector('[data-act="graphFileBlame"]'), 'branch', 'Open Blame') &&
    isIcon(fileRow.querySelector('[data-act="graphOpenFileTab"]'), 'external', 'Open in Tab'), 'a changed file has the icons of the panel Changes list: the file icon, Open File, Open Blame, Open in Tab and the status letter last (D34)')
  const before = t.calls.length
  await t.click('.graph-inspector [data-act="copySha"]')
  await t.click('.graph-inspector [data-act="copyCommitMsg"]')
  await t.click('.graph-inspector [data-act="graphOpenCommitTab"]')
  await t.click('.graph-inspector .gi-file [data-act="openFile"]')
  await t.click('.graph-inspector .gi-file [data-act="graphFileBlame"]')
  await t.click('.graph-inspector .gi-file [data-act="graphOpenFileTab"]')
  const acted = t.calls.slice(before).filter(([n]) => n.startsWith('scm.'))
    .map(([n, i]) => [n, i.text === HASH ? 'HASH' : i.text, i.hash === HASH ? 'HASH' : i.hash, i.rev === HASH ? 'HASH' : i.rev, i.path, i.tab].filter(Boolean).join(' '))
  check(acted.join('|') === 'scm.copy HASH|scm.copy Fix price|scm.commitDiffOpen HASH|scm.open src/a.ts|scm.fileBlameOpen HASH src/a.ts blame|scm.commitDiffOpen HASH src/a.ts',
    'the icon buttons copy the SHA and the message, open the commit, the file, its blame and its diff in a tab, and load no file diff in the pane: ' + acted.join('|'))
  await t.click('[data-act="graphCloseDetails"]')
  check(closed(), 'a click on the close button removes the pane and the selected row, and the graph rows stay')
  check(d.querySelector('.graph-split')?.classList.contains('details-closed'), 'with the pane closed .graph-split has the closed class')
  check(/\.graph-split\.details-closed \{[^}]*grid-template-columns: 1fr;[^}]*grid-template-rows: 1fr;/.test(css) &&
    /@media \(max-width: 820px\) \{[^@]*\.graph-split\.details-closed \{[^}]*grid-template-columns: 1fr;[^}]*grid-template-rows: 1fr;/.test(css), 'the closed state sets one column and one row, also at 820 px or less')
  await t.click('[data-act="graphRefresh"]')
  await tick()
  check(closed(), 'after a close a Refresh loads the graph again and keeps the pane closed')
  await t.click('.g-row[data-hash="' + H2 + '"]')
  await tick()
  check(d.querySelector('.graph-inspector .subject')?.textContent === 'Add cart' && d.querySelector('.g-row.sel')?.dataset.hash === H2, 'with the pane closed a click on a row shows the pane with that commit')
  await esc()
  check(closed(), 'with the pane open and nothing else open Escape closes the pane')
  await t.click('.g-row[data-hash="' + HASH + '"]')
  await tick()
  d.querySelector('.g-row').dispatchEvent(new t.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
  await tick()
  check(d.getElementById('cmenu') !== null, 'a right click on a row opens the context menu')
  await esc()
  check(!d.getElementById('cmenu') && d.querySelector('.graph-inspector') !== null, 'Escape with the context menu open closes the menu and the pane stays open')
  await esc()
  check(!d.querySelector('.graph-inspector'), 'a second Escape closes the pane')
  await t.click('.g-row[data-hash="' + HASH + '"]')
  await tick()
  const q = d.getElementById('graphQuery')
  q.focus()
  await esc(q)
  check(d.querySelector('.graph-inspector') !== null, 'Escape in the search field leaves the pane open')
  await t.click('[data-act="graphCloseDetails"]')
  d.querySelector('.g-row').dispatchEvent(new t.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
  await tick()
  await t.click('#cmenu [data-gcm="branch"]')
  check(d.querySelector('.graph-inspector #graphPromptInput') !== null, 'with the pane closed the new-branch item shows the pane with the name prompt')
  await t.click('[data-act="graphPromptCancel"]')
  check(closed(), 'Cancel of the name prompt removes the pane again')
  t.w.close()

  const zh = graphTab('zh-CN')
  await zh.open(graphStub)
  await tick()
  await zh.click('.g-row[data-hash="' + HASH + '"]')
  await tick()
  check(zh.d.querySelector('[data-act="graphCloseDetails"]')?.title === '关闭详情', 'with the UI language Chinese the close button title is 关闭详情')
  const zhTips = ['copySha', 'copyCommitMsg', 'graphOpenCommitTab', 'openFile', 'graphFileBlame', 'graphOpenFileTab']
    .map((a) => { const el = zh.d.querySelector(`.graph-inspector [data-act="${a}"]`); return el && el.title === el.getAttribute('aria-label') ? el.title : '?' })
  check(zhTips.join('|') === '复制 SHA|复制提交消息|新标签页打开|打开原文|查看 Blame|新标签页打开', 'with the UI language Chinese the icon buttons of the pane have Chinese titles and aria-labels (D34): ' + zhTips.join('|'))
  zh.w.close()

  // Module 1.6.3 (D27): graph rows take the keyboard focus; Enter or Space opens the pane, the arrows move the focus.
  const k = graphTab()
  await k.open(graphStub)
  await tick()
  const kd = k.d
  const rows = () => [...kd.querySelectorAll('.g-row')]
  const row = (h) => rows().find((r) => r.dataset.hash === h)
  const stops = () => rows().filter((r) => r.getAttribute('tabindex') === '0').map((r) => r.dataset.hash)
  const key = async (name, el = kd.activeElement) => { el.dispatchEvent(new k.w.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); await tick(); await tick() }
  const shut = () => !kd.querySelector('.graph-inspector') && !kd.querySelector('.g-row.sel')
  const infos = () => k.calls.filter(([n]) => n === 'scm.commitInfo').length
  check(shut() && stops().length === 1 && stops()[0] === HASH && rows().slice(1).every((r) => r.getAttribute('tabindex') === '-1'),
    'with the pane closed exactly one graph row is in the Tab order (the first row) and the other rows have tabindex -1')
  check(row(HASH).getAttribute('role') === 'button' && row(HASH).getAttribute('aria-label') === 'Fix price', 'a graph row is a button whose accessible name is the commit subject')
  check(/\.g-row:focus-visible \{[^}]*outline: 1px solid var\(--orca-ring/.test(kd.querySelector('style').textContent), 'a focused graph row shows the focus ring of the theme')
  row(HASH).focus()
  await key('ArrowDown')
  check(kd.activeElement === row(H2) && shut() && infos() === 0 && stops().join() === H2, 'with the pane closed Arrow Down on a focused row moves the focus to the next row and selects no commit')
  await key('ArrowUp')
  check(kd.activeElement === row(HASH) && shut() && infos() === 0, 'with the pane closed Arrow Up moves the focus back and selects no commit')
  await key('Enter')
  await tick()
  check(kd.querySelector('.g-row.sel')?.dataset.hash === HASH && kd.querySelector('.graph-inspector .subject')?.textContent === 'Fix price' && kd.activeElement === row(HASH),
    'Enter on a focused row selects that commit, opens the pane and the row keeps the focus')
  await key('ArrowDown')
  await tick()
  check(kd.querySelector('.g-row.sel')?.dataset.hash === H2 && kd.querySelector('.graph-inspector .subject')?.textContent === 'Add cart' && kd.activeElement === row(H2) && stops().join() === H2,
    'with the pane open Arrow Down selects the next commit and that row has the focus')
  await key('Escape')
  check(shut() && kd.activeElement === row(H2) && stops().join() === H2, 'Escape on a focused row closes the pane and the row keeps the focus and its Tab stop')
  await key(' ')
  await tick()
  check(kd.querySelector('.g-row.sel')?.dataset.hash === H2 && kd.querySelector('.graph-inspector .subject')?.textContent === 'Add cart' && kd.activeElement === row(H2),
    'Space on a focused row selects that commit and opens the pane')
  await key('Escape')
  check(shut(), 'Escape closes the pane opened with Space')
  await k.click('.g-row[data-hash="' + HASH + '"]')
  await tick()
  check(kd.querySelector('.g-row.sel')?.dataset.hash === HASH && kd.querySelector('.graph-inspector .subject')?.textContent === 'Fix price' && stops().join() === HASH,
    'a click on a row still opens the pane with that commit and makes it the row in the Tab order')
  await key('Escape', kd.body)
  check(shut(), 'Escape still closes the pane after a click')
  k.w.close()
}

// ---- GitLanes: Working-tree inline editing + auto-save (and read-only enforcement on staged/committed) ----
{
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  let disk = ['line1', 'line2', 'const price = 12', 'const extra = 1', 'line5'].join('\n') + '\n'
  let diskHash = 'h0'
  const writes = []
  const makeDiff = () => {
    const ls = disk.replace(/\n$/, '').split('\n')
    const body = ls.map((l, idx) => idx === 2 ? `-const price = 10\n+${l}` : (idx === 3 ? `+${l}` : ` ${l}`)).join('\n')
    return `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,4 +1,${ls.length} @@\n${body}\n`
  }
  const t = mount({
    extra: {
      'scm.diff': () => ({ text: makeDiff(), truncated: false }),
      'scm.hunks': () => ({ hunks: [] }),
      'scm.open': () => ({ opened: true }),
      'scm.readFile': (i) => i.staged ? { editable: false, reason: 'read_only' } : { editable: true, text: disk, eol: '\n', hash: diskHash },
      'scm.writeFile': (i) => {
        if (i.staged) throw new Error('Staged or committed views are read-only.')
        writes.push(i)
        disk = i.text
        diskHash = 'h' + writes.length
        return { saved: true, hash: diskHash }
      }
    }
  })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: false }))
  const { d, w } = t

  // Split view: right-side cells are editable, left-side cells are read-only, save badge & Edit File button appear.
  const editCells = [...d.querySelectorAll('td.code.editable[data-edit-line]')]
  check(editCells.length === 5, 'working-tree split diff marks every right-side line editable: ' + editCells.length)
  check(editCells.every((c) => c.getAttribute('contenteditable') === 'plaintext-only'), 'editable cells use plaintext-only contenteditable')
  check(d.querySelectorAll('td.code.del[contenteditable]').length === 0, 'left-side deleted cells are never editable')
  check(d.querySelector('#saveBadge')?.textContent === 'Auto-save', 'save badge shows Auto-save initially')
  check(d.querySelector('[data-mode="edit"]') !== null, 'working-tree diff offers Edit File mode')

  // Typing in line 3 triggers debounced auto-save and updates badge to Saved.
  const line3 = d.querySelector('td.code.editable[data-edit-line="3"]')
  line3.textContent = 'const price = 99'
  line3.dispatchEvent(new w.Event('input', { bubbles: true }))
  check(d.querySelector('#saveBadge')?.textContent === 'Saving…', 'typing shows Saving… status')
  await wait(550)
  check(writes.length === 1 && writes[0].text.includes('const price = 99') && writes[0].expectedHash === 'h0', 'debounced auto-save writes updated file with expectedHash: ' + JSON.stringify(writes[0]))
  check(d.querySelector('#saveBadge')?.textContent === 'Saved', 'badge updates to Saved after write')

  // Pressing Enter splits the line and auto-saves immediately.
  const line3Again = d.querySelector('td.code.editable[data-edit-line="3"]')
  line3Again.focus()
  const rEnter = d.createRange()
  rEnter.setStart(line3Again.firstChild, 11)
  rEnter.collapse(true)
  w.getSelection().removeAllRanges(); w.getSelection().addRange(rEnter)
  line3Again.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await tick(); await tick(); await tick()
  check(writes.length === 2 && disk.split('\n')[2] === 'const price' && disk.split('\n')[3] === ' = 99', 'Enter splits line and auto-saves immediately: ' + JSON.stringify(disk))

  // Inline mode: added & context lines are editable, deleted lines are NOT editable.
  await t.click('[data-mode="inline"]')
  check(d.querySelectorAll('table.inline td.code.editable[data-edit-line]').length > 0, 'inline working-tree view keeps current lines editable')
  check(d.querySelectorAll('table.inline td.code.del[contenteditable]').length === 0, 'inline deleted lines are never editable')

  // Full-file Edit mode edits the whole file and auto-saves.
  await t.click('[data-mode="edit"]')
  const ta = d.querySelector('#fullFileEditor')
  check(ta !== null && ta.value === disk, 'Edit File mode loads the full working-tree content')
  ta.value = 'completely replaced\nline two\n'
  ta.dispatchEvent(new w.Event('input', { bubbles: true }))
  ta.dispatchEvent(new w.FocusEvent('focusout', { bubbles: true }))
  await tick(); await tick()
  check(writes.length === 3 && disk === 'completely replaced\nline two\n', 'Edit File auto-saves on blur: ' + JSON.stringify(disk))

  // Open File button in working-tree header flushes pending edit and opens the source file in Orca.
  ta.value = 'flushed before open\n'
  ta.dispatchEvent(new w.Event('input', { bubbles: true }))
  await t.click('header [data-act="openFile"]')
  check(writes.length === 4 && disk === 'flushed before open\n', 'clicking Open File flushes pending edits before opening source file')
  const openCalls = t.calls.filter(([n]) => n === 'scm.open')
  check(openCalls.length === 1 && openCalls[0][1].workspaceId === 'w1' && openCalls[0][1].path === 'src/a.ts', 'Open File calls scm.open with exact workspaceId and path: ' + JSON.stringify(openCalls[0]))

  // Staged diff MUST be strictly read-only: no contenteditable, no Edit File, no save badge, no scm.readFile/writeFile calls,
  // while still allowing Open File to jump to the current file in Orca.
  const stagedCallsBefore = t.calls.length
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: true }))
  const stagedCalls = t.calls.slice(stagedCallsBefore)
  check(d.querySelectorAll('[contenteditable]').length === 0, 'staged diff has zero editable cells')
  check(d.querySelector('[data-mode="edit"]') === null && d.querySelector('#saveBadge') === null, 'staged diff hides Edit File and save badge')
  check(!stagedCalls.some(([n]) => n === 'scm.readFile' || n === 'scm.writeFile'), 'staged diff never calls scm.readFile or scm.writeFile')
  await t.click('header [data-act="openFile"]')
  check(t.calls.filter(([n]) => n === 'scm.open').length === 2, 'staged diff header Open File calls scm.open')

  // Commit diff MUST be strictly read-only too, and its per-file Open File button opens the file without toggling collapse.
  const commitCallsBefore = t.calls.length
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', hash: HASH, path: 'src/a.ts' }))
  const commitCalls = t.calls.slice(commitCallsBefore)
  check(d.querySelectorAll('[contenteditable]').length === 0, 'commit diff has zero editable cells')
  check(d.querySelector('[data-mode="edit"]') === null && d.querySelector('#saveBadge') === null, 'commit diff hides Edit File and save badge')
  check(!commitCalls.some(([n]) => n === 'scm.readFile' || n === 'scm.writeFile'), 'commit diff never calls scm.readFile or scm.writeFile')
  const commitFileOpen = mount({
    files: [{ path: 'src/a.ts', status: 'M', added: 1, removed: 0 }, { path: 'gone.ts', status: 'D', added: 0, removed: 2 }],
    extra: { 'scm.open': () => ({ opened: true }) }
  })
  await commitFileOpen.open(JSON.stringify({ v: 1, workspaceId: 'w1', hash: HASH, path: null }))
  check(commitFileOpen.d.querySelector('#f0 .file-h [data-act="openFile"]') !== null, 'commit file header shows Open File for existing files')
  check(commitFileOpen.d.querySelector('#f1 .file-h [data-act="openFile"]') === null, 'commit file header hides Open File for deleted files')
  await commitFileOpen.click('#f0 .file-h [data-act="openFile"]')
  check(commitFileOpen.calls.some(([n, i]) => n === 'scm.open' && i.path === 'src/a.ts') && !commitFileOpen.d.querySelector('#f0').classList.contains('collapsed'), 'clicking Open File on commit file header opens source without collapsing section')
}

// ---- GitLanes P0/P1: context expand, change nav, syntax highlight, conflict resolver, file history compare/restore, graph refs/menu, interactive rebase ----
{
  // 1. Context expand, change jump, syntax highlighting, and per-block conflict resolver.
  let disk = ['top', '<<<<<<< HEAD', 'const a = 1', '=======', 'const a = 2', '>>>>>>> branch', 'bot'].join('\n') + '\n'
  let diskHash = 'cf0'
  const diffContexts = []
  const stagedPaths = []
  const t = mount({
    extra: {
      'scm.diff': (i) => { diffContexts.push(i.context ?? 3); return { text: diffText, truncated: false } },
      'scm.hunks': () => ({ hunks: [] }),
      'scm.readFile': () => ({ editable: true, text: disk, eol: '\n', hash: diskHash }),
      'scm.writeFile': (i) => { disk = i.text; diskHash = 'cf1'; return { saved: true, hash: diskHash } },
      'scm.stage': (i) => { stagedPaths.push(i.paths); return {} }
    }
  })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'work', path: 'src/a.ts', staged: false }))
  check(t.d.querySelector('.syn-kw') !== null, 'syntax highlighter marks language keywords in code cells')
  check(t.d.querySelectorAll('.cf-block').length === 1, 'conflict panel renders per-block Accept Current/Incoming/Both controls')
  await t.click('[data-act="navChange"][data-dir="1"]')
  check(t.d.querySelector('tr.chg-start.chg-focus') !== null, 'Next Change button focuses the first change block')
  await t.click('[data-act="expandCtx"][data-step="20"]')
  check(diffContexts.includes(23), 'Expand +20 requests diff with context=23: ' + diffContexts.join(','))
  await t.click('[data-act="resolveBlock"][data-choice="both"]')
  await tick()
  check(disk === 'top\nconst a = 1\nconst a = 2\nbot\n', 'Accept Both resolves conflict markers and auto-saves: ' + JSON.stringify(disk))
  check(t.d.querySelector('[data-act="stageResolved"]') !== null, 'after resolving last conflict, Stage Resolved File button appears')
  await t.click('[data-act="stageResolved"]')
  check(stagedPaths.length === 1 && stagedPaths[0][0] === 'src/a.ts', 'Stage Resolved File stages the path')

  // 2. File History two-revision compare and 2-click restore.
  const H2 = 'c'.repeat(40)
  const restored = []
  const fh = mount({
    extra: {
      'scm.fileBlame': () => ({ path: 'src/a.ts', rev: HASH, truncated: false, lines: [] }),
      'scm.fileHistory': () => ({
        entries: [
          { hash: HASH, short: 'aaaaaaa', subject: 'newer', author: 'Ada', email: 'a@x.io', timestamp: 1700000100, path: 'src/a.ts', added: 1, removed: 0 },
          { hash: H2, short: 'ccccccc', subject: 'older', author: 'Ada', email: 'a@x.io', timestamp: 1700000000, path: 'src/a.ts', added: 2, removed: 0 }
        ],
        hasMore: false
      }),
      'scm.compareFileDiff': () => ({ text: diffText, truncated: false }),
      'scm.restoreFileAt': (i) => { restored.push(i); return {} }
    }
  })
  await fh.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'blame', path: 'src/a.ts', rev: 'HEAD', tab: 'history' }))
  await fh.click('[data-act="fhCompare"]', 0)
  await fh.click('[data-act="fhCompare"]', 1)
  check(fh.calls.some(([n, i]) => n === 'scm.compareFileDiff' && i.from === H2 && i.to === HASH), 'File History compares two selected revisions oldest->newest')
  check(fh.d.querySelector('.fh-cmp-diff table.diff') !== null, 'File History renders the two-revision comparison diff')
  await fh.click('[data-act="fhRestore"]', 1)
  check(restored.length === 0, 'Restore requires confirmation click')
  await fh.click('[data-act="fhRestore"]', 1)
  check(restored.length === 1 && restored[0].hash === H2 && restored[0].path === 'src/a.ts', 'confirmed Restore calls scm.restoreFileAt')

  // 3. Commit Graph refs multi-select filter, full-message copy, and interactive hover popover.
  const logInputs = []
  const copiedTexts = []
  const fullGraphMsg = 'Fix price\n\nDetailed body line 1\nDetailed body line 2'
  const gr = mount({
    files: [{ path: 'src/a.ts', status: 'M', added: 1, removed: 0 }],
    extra: {
      'scm.log': (i) => { logInputs.push(i); return { commits: [{ hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1h ago', refs: ['HEAD -> main'], parents: [H2], subject: 'Fix price', message: fullGraphMsg }], graph: [{ lane: 0, color: 0, top: [], bottom: [], width: 1 }] } },
      'scm.commitInfo': () => ({ hash: HASH, short: 'aaaaaaa', author: 'Ada', email: 'a@x.io', timestamp: 1700000000, parents: [H2], refs: [], subject: 'Fix price', message: fullGraphMsg }),
      'scm.copy': (i) => { copiedTexts.push(i.text); return { copied: true } },
      'scm.branches': () => ({ branches: [{ name: 'main', current: true }, { name: 'topic', current: false }] }),
      'scm.refs': () => ({ remotes: ['origin'], remoteBranches: ['origin/main'], tags: ['v1.0.0'] }),
      'scm.rebaseOpen': () => ({ opened: true }),
      'scm.status': () => ({ branch: 'main', upstream: null, ahead: 0, behind: 0, staged: [], changes: [], conflicts: [] }),
      'scm.commitAction': () => ({ branch: null, upstream: null, ahead: 0, behind: 0, staged: [], changes: [], conflicts: [] })
    }
  })
  await gr.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true, repoName: 'demo' }))
  await gr.menu('[data-act="graphRefToggle"]')
  const cb = gr.d.querySelector('input[data-graph-ref="topic"]')
  check(cb !== null, 'Commit Graph Refs popover lists branches for multi-select filtering')
  cb.checked = true; cb.dispatchEvent(new gr.w.Event('change', { bubbles: true })); await tick(); await tick()
  check(logInputs.some((i) => Array.isArray(i.refs) && i.refs.includes('topic')), 'checking a ref reloads scm.log with refs filter')
  // D27: the tab opens with the details pane closed; a click on the row opens it.
  await gr.click('.g-row[data-act="graphSelect"]')
  await tick()
  check(gr.d.querySelector('[data-act="copyCommitMsg"]') !== null, 'Commit Graph inspector renders Copy Commit Message button')
  await gr.click('[data-act="copyCommitMsg"]')
  check(copiedTexts.at(-1) === fullGraphMsg, 'Commit Graph inspector Copy Commit Message copies full multi-line message')
  gr.d.querySelector('.g-row').dispatchEvent(new gr.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
  await tick()
  check(gr.d.querySelector('#cmenu [data-gcm="copyMsg"]') !== null, 'Commit Graph row context menu includes Copy Commit Message')
  await gr.click('#cmenu [data-gcm="copyMsg"]')
  check(copiedTexts.at(-1) === fullGraphMsg, 'Commit Graph context menu Copy Commit Message copies full multi-line message, not just subject')
  gr.d.querySelector('.g-row').dispatchEvent(new gr.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
  await tick()
  check(gr.d.querySelector('#cmenu [data-gcm="rebaseFrom"]') !== null, 'Commit Graph row right-click opens full GitLens context menu')
  await gr.click('#cmenu [data-gcm="rebaseFrom"]')
  check(gr.calls.some(([n, i]) => n === 'scm.rebaseOpen' && i.base === H2), 'Interactive Rebase from Parent opens rebase stub from parent commit')
  {
    // D38: Checkout Detached asks first and checks the commit out only on Switch.
    const BODY = 'The files in this folder change. Changes that are not committed stay; git stops if they would be overwritten.'
    const sent = () => gr.calls.filter(([n, i]) => n === 'scm.commitAction' && i.action === 'checkout')
    const ask = () => gr.d.getElementById('cmenu')
    const openAsk = async () => {
      gr.d.querySelector('.g-row').dispatchEvent(new gr.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
      await tick(); await gr.click('#cmenu [data-gcm="checkout"]')
    }
    const key = async (k) => { gr.d.activeElement.dispatchEvent(new gr.w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await tick() }
    await openAsk()
    check(sent().length === 0 && ask()?.querySelector('.ask-q')?.textContent === 'Switch demo from main to commit aaaaaaa (detached)?' && ask().textContent.includes(BODY),
      'Checkout Detached shows the question first and sends nothing: ' + (ask() ? ask().textContent : 'no question'))
    check(gr.d.activeElement === ask()?.querySelector('[data-ask="switch"]') && ask().querySelector('[data-ask="cancel"]')?.textContent === 'Cancel', 'Switch is focused, Cancel beside it')
    await gr.click('#cmenu [data-ask="cancel"]')
    check(sent().length === 0 && !ask(), 'Cancel on Checkout Detached sends nothing')
    await openAsk(); await key('Escape')
    check(sent().length === 0 && !ask(), 'Escape on Checkout Detached sends nothing')
    await openAsk(); await gr.click('#cmenu [data-ask="switch"]')
    check(sent().length === 1 && sent()[0][1].hash === HASH && !ask(), 'Switch checks the commit out, once')
    await openAsk(); await key('Enter'); await tick()
    check(sent().length === 2, 'Enter on Switch confirms')
    // The Chinese texts are in step with the English ones.
    const zh = gr.w.eval('I18N_ZH')
    check(['Switch', 'Switch {folder} from {from} to {to}?', 'Switch {folder} from {from} to commit {short} (detached)?', BODY, 'detached HEAD', 'this folder'].every((k) => zh[k]),
      'every text of the checkout question has its Chinese text')
  }

  // Interactive hover popover in Commit Graph stays open on hover and copies partial selection.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const gSub = gr.d.querySelector('.g-row .g-sub')
  gSub.dispatchEvent(new gr.w.MouseEvent('mouseover', { bubbles: true }))
  await wait(300)
  const gTip = gr.d.getElementById('tip')
  check(gTip.classList.contains('on') && gTip.classList.contains('interactive'), 'Commit Graph subject hover opens interactive message popover')
  const gBody = gTip.querySelector('.tip-body')
  check(gBody && gBody.textContent === fullGraphMsg, 'Commit Graph hover popover displays full multi-line message')
  gSub.dispatchEvent(new gr.w.MouseEvent('mouseout', { bubbles: true, relatedTarget: gTip }))
  gTip.dispatchEvent(new gr.w.MouseEvent('mouseenter', { bubbles: false }))
  await wait(350)
  check(gTip.classList.contains('on'), 'Commit Graph hover popover stays open when hovered')
  const gRange = gr.d.createRange()
  gRange.setStart(gBody.firstChild, 0); gRange.setEnd(gBody.firstChild, 9)
  const gSel = gr.w.getSelection()
  gSel.removeAllRanges(); gSel.addRange(gRange)
  gTip.querySelector('[data-tip-act="copy"]').dispatchEvent(new gr.w.MouseEvent('click', { bubbles: true }))
  await tick()
  check(copiedTexts.at(-1) === 'Fix price' && !gTip.classList.contains('on'), 'Commit Graph popover Copy copies partial selection and immediately closes popover')
  gSub.dispatchEvent(new gr.w.MouseEvent('mouseover', { bubbles: true }))
  await wait(300)
  check(gTip.classList.contains('on'), 'Commit Graph popover re-opens on hover')
  gr.w.dispatchEvent(new gr.w.Event('blur'))
  check(!gTip.classList.contains('on'), 'window blur closes Commit Graph popover')

  // 4. Visual Interactive Rebase editor.
  const rbSent = []
  const rb = mount({
    extra: {
      'scm.rebaseCommits': () => ({
        base: H2, isRoot: false, branch: 'main',
        commits: [
          { hash: HASH, short: 'aaaaaaa', subject: 'first', message: 'first', author: 'Ada', email: 'a@x.io', timestamp: 1700000000, parents: [H2], refs: [] },
          { hash: 'd'.repeat(40), short: 'ddddddd', subject: 'second', message: 'second', author: 'Ada', email: 'a@x.io', timestamp: 1700000100, parents: [HASH], refs: [] }
        ]
      }),
      'scm.interactiveRebase': (i) => { rbSent.push(i); return { status: {}, conflicts: false } }
    }
  })
  await rb.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'rebase', base: H2 }))
  check(rb.d.querySelectorAll('.rb-row').length === 2, 'Interactive Rebase lists commits in rebase range')
  const sel0 = rb.d.querySelector('select[data-rb-act="0"]')
  sel0.value = 'reword'; sel0.dispatchEvent(new rb.w.Event('change', { bubbles: true })); await tick()
  const taMsg = rb.d.querySelector('textarea[data-rb-msg="0"]')
  check(taMsg !== null, 'choosing reword displays inline commit message textarea')
  taMsg.value = 'rewritten title'; taMsg.dispatchEvent(new rb.w.Event('input', { bubbles: true }))
  await rb.click('[data-act="rbMove"][data-idx="1"][data-dir="-1"]')
  await rb.click('[data-act="rebaseStart"]')
  check(rbSent.length === 1 && rbSent[0].entries[0].hash === 'd'.repeat(40) && rbSent[0].entries[1].action === 'reword' && rbSent[0].entries[1].message === 'rewritten title', 'Start Rebase sends reordered & reworded plan: ' + JSON.stringify(rbSent[0]))
}

// ---- the repo select in the Commit Graph tab: it opens on the active repo of the workspace, then a pick changes only the tab (D44) ----
{
  const REPOS = [
    { id: 'w1', path: '', name: 'demo', isRoot: true },
    { id: 'w1::orca-plugin', path: 'orca-plugin', name: 'orca-plugin', isRoot: false },
    { id: 'w1::tmp/orca', path: 'tmp/orca', name: 'orca', isRoot: false }
  ]
  /** An editor tab on a stub, with a worker that keeps the active repo of `w1` as the real one does. */
  // `wts`: the linked worktrees of each repo, by repo path, as `scm.repos` with `worktrees: true` lists them; `log`: the
  // reply to `scm.log`, when the test needs its own.
  function repoTab({ stubText, active = '', repos = REPOS, wts = {}, log, lang, label = 'graph tab' }) {
    const calls = []
    const listeners = {}
    const storageListeners = []
    const worker = { active }
    const all = () => repos.flatMap((r) => [r, ...(wts[r.path] || [])])
    const reply = () => { const r = all().find((x) => x.path === worker.active) || repos[0]; return { workspaceId: 'w1', active: r.path, id: r.id, repos: structuredClone(repos), truncated: false } }
    const vc = new VirtualConsole(); vc.on('jsdomError', (e) => errors.push(label + ': ' + String(e.detail || e.message)))
    let onDoc
    const dom = new JSDOM(html, {
      runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
      beforeParse(w) {
        w.scrollTo = () => {}
        w.Element.prototype.scrollIntoView = function () {}
        w.orca = {
          document: { onDidChange: (fn) => { onDoc = fn; return { dispose() {} } } },
          storage: { get: async () => null, set: async () => {}, onDidChange: (fn) => { storageListeners.push(fn); return { dispose() {} } } },
          settings: lang ? { get: async (k) => (k === 'uiLanguage' ? lang : null) } : undefined,
          plugin: {
            on: (event, fn) => { (listeners[event] ||= []).push(fn); return { dispose() {} } },
            request: async (name, input) => {
              if (input && JSON.stringify(input, (k, v) => (v === undefined ? '__undefined__' : v)).includes('__undefined__')) errors.push(`FAILED: ${label}: request ${name} carries undefined`)
              calls.push([name, input])
              if (name === 'scm.activeRepo') return reply()
              if (name === 'scm.repos') return { repos: structuredClone(repos).map((r) => ({ ...r, worktrees: structuredClone(wts[r.path] || []) })), truncated: false, active: worker.active }
              if (name === 'scm.setActiveRepo') {
                const r = all().find((x) => x.id === input.workspaceId)
                if (!r) throw new Error('Unknown repository.')
                worker.active = r.path
                return reply()
              }
              if (name === 'scm.log' && log) return log(input)
              if (name === 'scm.log') return { commits: [{ hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: [], parents: [], subject: 'In ' + input.workspaceId }], graph: [{ lane: 0, color: 0, top: [], bottom: [], width: 1 }] }
              if (name === 'scm.commitInfo') return { hash: HASH, short: 'aaaaaaa', subject: 'S', message: 'S', author: 'Ada', email: 'a@x.io', timestamp: 1700000000, parents: [], refs: [] }
              if (name === 'scm.commitFiles') return { files: [] }
              if (name === 'scm.blame') return { lines: [], commits: {} }
              if (name === 'scm.fileHistory') return { items: [], hasMore: false }
              return {}
            }
          }
        }
      }
    })
    const w = dom.window, d = w.document
    const settle = async () => { for (let i = 0; i < 5; i++) await tick() }
    return {
      w, d, calls, worker, settle,
      open: async (text = stubText) => { onDoc({ version: 1, readOnly: true, content: { kind: 'text', text } }); await settle() },
      post: async (event, payload) => { for (const fn of listeners[event] || []) fn(payload); await settle() },
      storageChanged: async (key) => { for (const fn of storageListeners) fn({ key }); await settle() },
      click: async (el) => { if (!el) { errors.push(label + ': missing element'); return } el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await settle() },
      key: async (el, key) => { if (!el) { errors.push(label + ': missing element for ' + key); return } el.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); await settle() },
      pick: () => d.getElementById('graphRepoPick'),
      list: () => d.getElementById('graphRepoList'),
      opts: () => [...d.querySelectorAll('#graphRepoList .graph-repo-opt')],
      after: (n, name) => calls.slice(n).filter(([c]) => c === name)
    }
  }
  const graphStub = (workspaceId, repoName) => JSON.stringify({ v: 1, workspaceId, kind: 'graph', all: true, repoName })

  // A tab opened for orca-plugin while orca-plugin is the active repo.
  const t = repoTab({ stubText: graphStub('w1::orca-plugin', 'orca-plugin'), active: 'orca-plugin' })
  await t.open()
  check(t.calls.some(([n, i]) => n === 'scm.activeRepo' && i.workspaceId === 'w1::orca-plugin'), 'the graph tab asks the worker for the active repo of its workspace')
  check(t.d.querySelector('.g-repo')?.textContent === 'orca-plugin' && t.pick()?.closest('.g-repo') && t.d.querySelector('.g-bar')?.firstElementChild === t.d.querySelector('.g-repo'), 'the top bar starts with the repo select, in place of the repo name (D32): ' + t.d.querySelector('.g-repo')?.textContent)
  check(t.pick()?.tagName === 'BUTTON' && t.pick().getAttribute('aria-haspopup') === 'listbox' && t.pick().getAttribute('aria-expanded') === 'false', 'the header select is a listbox button')
  check(t.after(0, 'scm.log')[0]?.[1].workspaceId === 'w1::orca-plugin', 'the graph is read for orca-plugin')
  check(/\.graph-repo-pick \{[^}]*font: inherit[^}]*color: var\(--orca-foreground\)/.test(t.d.querySelector('style').textContent) && /\.graph-repo-list \{[^}]*var\(--orca-popover/.test(t.d.querySelector('style').textContent), 'the select takes the header font and Orca theme colors')

  await t.click(t.pick())
  check(t.list() && t.pick().getAttribute('aria-expanded') === 'true', 'a click opens the list')
  check(t.opts().map((o) => o.querySelector('.nm').textContent + ' ' + o.querySelector('.p').textContent).join(', ') === 'demo /, orca-plugin orca-plugin, orca tmp/orca', 'the list has every repo with its relative path, the root first as /: ' + t.opts().map((o) => o.textContent).join(', '))
  check(t.opts()[1].getAttribute('aria-selected') === 'true' && t.d.activeElement === t.opts()[1], 'the active repo is marked and focused')
  await t.key(t.d.activeElement, 'ArrowDown')
  check(t.d.activeElement === t.opts()[2], 'ArrowDown moves to the next repo')
  await t.key(t.d.activeElement, 'ArrowDown')
  check(t.d.activeElement === t.opts()[0], 'ArrowDown wraps to the root repo')
  await t.key(t.d.activeElement, 'Escape')
  check(!t.list() && t.d.activeElement === t.pick() && t.pick().textContent === 'orca-plugin', 'Escape closes the list and leaves the repo')

  // Keyboard pick of the root repo: only the graph switches (D44).
  let n = t.calls.length
  await t.key(t.pick(), 'ArrowDown')
  check(t.list() && t.d.activeElement === t.opts()[1], 'ArrowDown on the focused select opens the list')
  await t.key(t.d.activeElement, 'ArrowUp')
  await t.key(t.d.activeElement, 'Enter')
  check(!t.after(n, 'scm.setActiveRepo').length && t.worker.active === 'orca-plugin', 'D44: Enter on demo sends no scm.setActiveRepo, the active repo stays orca-plugin: ' + t.worker.active)
  check(!t.list() && t.pick()?.textContent === 'demo' && t.after(n, 'scm.log').at(-1)?.[1].workspaceId === 'w1' && t.d.querySelector('.g-row')?.textContent.includes('In w1'), 'the tab shows the graph of the root repo')
  check(t.d.activeElement === t.pick(), 'the focus is back on the select')

  // A click pick of tint-like nested repo.
  n = t.calls.length
  await t.click(t.pick()); await t.click(t.opts()[2])
  check(!t.after(n, 'scm.setActiveRepo').length && t.worker.active === 'orca-plugin' && t.after(n, 'scm.log').at(-1)?.[1].workspaceId === 'w1::tmp/orca' && t.pick()?.textContent === 'orca', 'D44: a click on orca switches the graph to tmp/orca and leaves the active repo')
  await t.click(t.d.querySelector('.g-row'))
  check(t.after(n, 'scm.commitInfo')[0]?.[1].workspaceId === 'w1::tmp/orca' && t.after(n, 'scm.commitFiles')[0]?.[1].workspaceId === 'w1::tmp/orca' && t.d.querySelector('.graph-inspector .subject')?.textContent === 'S', 'D44: a click on a row opens the commit details, read from tmp/orca')
  const others = t.calls.slice(n).filter(([c, i]) => i && i.workspaceId && c !== 'scm.activeRepo' && c !== 'scm.repos' && i.workspaceId !== 'w1::tmp/orca')
  check(!others.length, 'every request of the tab after the pick holds tmp/orca: ' + others.map(([c, i]) => c + ' ' + i.workspaceId).join(', '))

  // A switch in the panel, its stored repo and the tab coming back into view do not change the tab (D44).
  n = t.calls.length
  t.worker.active = ''
  await t.post('scm.activeRepoChanged', { workspaceId: 'w1', active: '', id: 'w1' })
  await t.storageChanged('active:w1')
  t.d.dispatchEvent(new t.w.Event('visibilitychange')); await t.settle()
  check(t.pick()?.textContent === 'orca' && !t.after(n, 'scm.log').length && t.d.querySelector('.g-row')?.textContent.includes('In w1::tmp/orca'), 'D44: a later switch in the panel does not change the open tab')
  // A pick of a repo shows its whole history: a tab on Current branch goes to All branches.
  await t.click(t.d.getElementById('graphBranchBtn')); await t.click(t.d.querySelector('[data-act="graphScope"][data-all="0"]'))
  n = t.calls.length
  await t.click(t.pick()); await t.click(t.opts()[1])
  check(t.after(n, 'scm.log').at(-1)?.[1].workspaceId === 'w1::orca-plugin' && t.after(n, 'scm.log').at(-1)?.[1].all === true && t.d.querySelector('.g-branch-label')?.textContent === 'All branches', 'D44: a pick of a repo shows its whole history: ' + JSON.stringify(t.after(n, 'scm.log').at(-1)?.[1]))

  // Open Commit Graph brings the open tab back to the panel's repo.
  n = t.calls.length
  await t.post('scm.graphShow', { workspaceId: 'w2', id: 'w2' })
  check(t.pick()?.textContent === 'orca-plugin' && !t.after(n, 'scm.log').length, 'Open Commit Graph of another workspace is ignored')
  await t.post('scm.graphShow', { workspaceId: 'w1', id: 'w1' })
  check(t.pick()?.textContent === 'demo' && t.after(n, 'scm.log').at(-1)?.[1].workspaceId === 'w1' && !t.after(n, 'scm.setActiveRepo').length, 'D44: Open Commit Graph shows the repo of the panel in the open tab')
  n = t.calls.length
  await t.post('scm.graphShow', { workspaceId: 'w1', id: 'w1' })
  check(!t.after(n, 'scm.log').length, 'Open Commit Graph for the repo the tab shows leaves the tab as it is')
  t.w.close()

  // The one Commit Graph tab of a workspace: its stub holds the workspace's own id and no repo name.
  const wsStub = (all) => JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all })
  const g = repoTab({ stubText: wsStub(true), active: 'orca-plugin', label: 'workspace graph tab' })
  await g.open()
  check(g.pick()?.textContent === 'orca-plugin' && g.d.querySelector('.g-repo')?.textContent === 'orca-plugin', 'a workspace graph tab shows the active repo in its header: ' + g.d.querySelector('.g-repo')?.textContent)
  check(g.after(0, 'scm.log').at(-1)?.[1].workspaceId === 'w1::orca-plugin' && g.d.querySelector('.g-row')?.textContent.includes('In w1::orca-plugin'), 'a workspace graph tab shows the graph of the active repo')
  n = g.calls.length
  g.worker.active = 'tmp/orca'
  await g.post('scm.graphShow', { workspaceId: 'w1', id: 'w1::tmp/orca' })
  check(g.pick()?.textContent === 'orca' && g.after(n, 'scm.log').at(-1)?.[1].workspaceId === 'w1::tmp/orca' && g.d.querySelector('.g-row')?.textContent.includes('In w1::tmp/orca'), 'after Open Commit Graph with another active repo the workspace graph tab shows that repo')
  check(g.after(0, 'scm.log').every(([, i]) => i.all === true) && g.d.querySelector('.g-branch-label')?.textContent === 'All branches', 'the tab shows all branches as its stub asks')
  n = g.calls.length
  await g.open(wsStub(false))
  check(g.after(n, 'scm.log').at(-1)?.[1].all === false && g.after(n, 'scm.log').at(-1)?.[1].workspaceId === 'w1::tmp/orca' && g.d.querySelector('.g-branch-label')?.textContent === 'Current branch', 'the tab asked for the current branch shows the current branch, of the active repo: ' + JSON.stringify(g.after(n, 'scm.log').at(-1)?.[1]))
  g.w.close()
  const g1 = repoTab({ stubText: wsStub(true), repos: [REPOS[0]], label: 'one repo workspace tab' })
  await g1.open()
  check(!g1.pick() && g1.d.querySelector('.g-repo')?.textContent === 'demo', 'a workspace graph tab with one repo names that repo with no select: ' + g1.d.querySelector('.g-repo')?.textContent)
  g1.w.close()
  // A stub written before, with a nested id: the tab still shows its graph.
  const old = repoTab({ stubText: graphStub('w1::tmp/orca', 'orca'), active: 'tmp/orca', label: 'nested graph stub tab' })
  await old.open()
  check(old.after(0, 'scm.log').at(-1)?.[1].workspaceId === 'w1::tmp/orca' && old.d.querySelectorAll('.g-row').length === 1 && old.pick()?.textContent === 'orca', 'a graph tab whose stub holds a nested id still shows its graph')
  old.w.close()

  // One repo: the plain name, no select.
  const one = repoTab({ stubText: graphStub('w1', 'demo'), repos: [REPOS[0]], label: 'one repo tab' })
  await one.open()
  check(!one.pick() && one.d.querySelector('.g-repo')?.textContent === 'demo', 'with one repo the header shows the plain repo name and no select')
  one.w.close()

  // Chinese.
  const zh = repoTab({ stubText: graphStub('w1', 'demo'), lang: 'zh-CN', label: 'zh tab' })
  await zh.open()
  check(zh.pick()?.title === '切换仓库' && zh.pick()?.getAttribute('aria-label') === '仓库: demo', 'with uiLanguage zh-CN the select is Chinese: ' + zh.pick()?.title)
  zh.w.close()

  // D33: the select lists each repo with its linked worktrees indented under it, as the panel's does (D21). D37: a
  // worktree pick filters the graph to that worktree's branch; the active repo, and so the panel, stays.
  {
    const WTS = {
      '': [{ id: 'w1::wt-feat', path: 'wt-feat', name: 'wt-feat', branch: 'feat', head: 'bbbbbbb', upstream: 'origin/feat' }],
      'orca-plugin': [{ id: 'w1::orca-plugin@hot', path: 'orca-plugin@hot', name: 'hot', head: 'ccccccc' }]
    }
    // The same history in each folder; HEAD is the branch of the folder the graph is read in. The whole graph has three
    // commits; a refs filter (one branch or hash) reads only the first, as `git log <ref>` would.
    const wtLog = (input) => {
      const inFeat = input.workspaceId === 'w1::wt-feat'
      const other = (h, subject) => ({ hash: h.repeat(40), short: h.repeat(7), author: 'Bo', date: '2 hours ago', parents: [], subject, refs: [], refKinds: [] })
      const all = [{ hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', parents: [], subject: 'Shared',
        refs: inFeat ? ['HEAD -> feat', 'main'] : ['HEAD -> main', 'feat'], refKinds: ['head', 'local'] }, other('d', 'Other one'), other('e', 'Other two')]
      const commits = Array.isArray(input.refs) && input.refs.length ? all.slice(0, 1) : all
      return {
        commits,
        graph: commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 })),
        worktrees: [{ path: '/w/demo', name: 'demo', branch: 'main', head: 'aaaaaaa', isMain: true }, { path: '/w/demo/wt-feat', name: 'wt-feat', branch: 'feat', head: 'aaaaaaa' }]
      }
    }
    const x = repoTab({ stubText: JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true }), wts: WTS, log: wtLog, label: 'worktree select tab' })
    await x.open()
    check(x.calls.some(([c, i]) => c === 'scm.repos' && i.workspaceId === 'w1' && i.worktrees === true && i.summary === false), 'the graph tab asks the worker for the worktrees of each repo, with no git status')
    check(x.pick()?.textContent === 'demo' && x.d.querySelector('.g-row .g-badge.head.filled')?.textContent === 'main', 'the tab opens on demo, main is the filled current branch chip: ' + x.d.querySelector('.g-row .g-badge.head')?.textContent)
    await x.click(x.pick())
    const rows = () => x.opts().map((o) => [o.classList.contains('wt-opt') ? 'wt' : 'repo', o.querySelector('svg')?.dataset.icon, o.querySelector('.nm')?.textContent, o.querySelector('.p')?.textContent, o.querySelector('.ck')?.textContent].join(' '))
    check(rows().join(', ') === 'repo repo demo / ✓, wt worktree feat wt-feat , repo repo orca-plugin orca-plugin , wt worktree detached @ccccccc hot , repo repo orca tmp/orca ',
      'the header select lists each repo with the codicon repo, its worktrees indented under it with the codicon worktree, the branch (or detached @<hash>) and the folder name; the check on demo: ' + rows().join(', '))
    check(x.opts().every((o) => o.querySelectorAll('svg').length === 1), 'each row has one icon only')
    const css = x.d.querySelector('style').textContent
    check(/\.graph-repo-opt\.wt-opt \{[^}]*padding-left/.test(css) && /\.graph-repo-opt\.wt-opt::before \{[^}]*border-left: 1px solid/.test(css) && /\.graph-repo-opt \.p \{[^}]*color: var\(--dim\)/.test(css), 'a worktree row is indented with a thin guide line, the folder name in the dim color')
    check(x.d.activeElement === x.opts()[0], 'the shown repo is focused')
    const rowsN = () => x.d.querySelectorAll('.g-row').length
    const count = () => x.d.querySelector('.g-count')?.textContent
    check(rowsN() === 3 && count() === 'All branches · 3 commits', 'the whole graph has 3 commits: ' + count())
    // The same keyboard: ArrowDown reaches the worktree row, Enter picks it.
    let m = x.calls.length
    await x.key(x.d.activeElement, 'ArrowDown')
    check(x.d.activeElement === x.opts()[1], 'ArrowDown moves to the worktree row')
    await x.key(x.d.activeElement, 'Enter')
    let wl = x.after(m, 'scm.log').at(-1)?.[1]
    check(!x.after(m, 'scm.setActiveRepo').length && x.worker.active === '', 'D37: a worktree pick sends no scm.setActiveRepo, the active repo stays: ' + JSON.stringify(x.after(m, 'scm.setActiveRepo')))
    check(wl?.workspaceId === 'w1' && JSON.stringify(wl.refs) === '["feat","origin/feat"]' && wl.all === false, 'D37: a worktree pick sends scm.log with that worktree\'s branch and its upstream as the refs: ' + JSON.stringify(wl))
    check(rowsN() === 1 && count() === 'Worktree wt-feat · feat · 1 commit', 'D37: the graph shows fewer rows and the line over the list names the worktree: ' + count())
    check(x.d.querySelector('.g-row .g-badge.head.filled')?.textContent === 'main', 'the current branch chip stays the one of the repo: ' + x.d.querySelector('.g-row .g-badge.filled')?.textContent)
    check(!x.list() && x.pick()?.textContent === 'demo' && x.d.activeElement === x.pick(), 'the select names the repo of the worktree and keeps the focus')
    await x.click(x.pick())
    check(x.opts()[1].getAttribute('aria-selected') === 'true' && x.opts()[1].querySelector('.ck').textContent === '✓' && !x.opts()[0].querySelector('.ck').textContent && x.d.activeElement === x.opts()[1], 'the worktree row has the check mark and the focus')
    // A pick of the repo row shows the whole graph again.
    m = x.calls.length
    await x.click(x.opts()[0])
    wl = x.after(m, 'scm.log').at(-1)?.[1]
    check(wl?.workspaceId === 'w1' && !wl.refs && wl.all === true && rowsN() === 3 && count() === 'All branches · 3 commits' && !x.after(m, 'scm.setActiveRepo').length, 'D37: a pick of the repo row shows the whole graph again: ' + JSON.stringify(wl) + ' ' + count())
    await x.click(x.pick())
    check(x.opts()[0].querySelector('.ck').textContent === '✓' && !x.opts()[1].querySelector('.ck').textContent, 'the check mark is back on the repo row')
    // Pick the worktree again, then All branches in the branches menu.
    await x.click(x.opts()[1])
    check(count() === 'Worktree wt-feat · feat · 1 commit', 'a click on the worktree row filters the graph too: ' + count())
    m = x.calls.length
    await x.click(x.d.getElementById('graphBranchBtn'))
    await x.click(x.d.querySelector('[data-act="graphScope"][data-all="1"]'))
    wl = x.after(m, 'scm.log').at(-1)?.[1]
    check(wl?.workspaceId === 'w1' && !wl.refs && wl.all === true && rowsN() === 3 && count() === 'All branches · 3 commits', 'D37: All branches in the branches menu shows the whole graph again: ' + JSON.stringify(wl) + ' ' + count())
    await x.click(x.pick())
    check(x.opts()[0].querySelector('.ck').textContent === '✓' && !x.opts()[1].querySelector('.ck').textContent, 'the check mark follows back to the repo row')
    // A detached worktree of another repo: the graph shows that repo, filtered to the hash of its HEAD; the active repo
    // stays (D44).
    m = x.calls.length
    await x.click(x.opts()[3])
    wl = x.after(m, 'scm.log').at(-1)?.[1]
    check(!x.after(m, 'scm.setActiveRepo').length && x.worker.active === '' && wl?.workspaceId === 'w1::orca-plugin' && JSON.stringify(wl.refs) === '["ccccccc"]', 'D44: a detached worktree of another repo: the graph shows its HEAD in its repo, and the active repo stays: ' + JSON.stringify(wl))
    check(x.pick()?.textContent === 'orca-plugin' && count() === 'Worktree hot · detached @ccccccc · 1 commit', 'the line names the detached worktree: ' + count())
    await x.click(x.pick())
    check(x.opts()[3].getAttribute('aria-selected') === 'true' && !x.opts()[2].querySelector('.ck').textContent, 'the detached worktree row has the check mark')
    await x.key(x.d.activeElement, 'Escape')
    // Open Commit Graph while the panel is on a worktree: the tab shows that worktree's folder.
    m = x.calls.length
    await x.post('scm.graphShow', { workspaceId: 'w1', id: 'w1::orca-plugin@hot' })
    check(x.after(m, 'scm.log').at(-1)?.[1].workspaceId === 'w1::orca-plugin@hot' && x.pick()?.textContent === 'orca-plugin' && !x.after(m, 'scm.setActiveRepo').length, 'Open Commit Graph shows the worktree picked in the panel, and nothing is sent back')
    check(!x.after(m, 'scm.log').at(-1)?.[1].refs && count() === 'All branches · 3 commits', 'the worktree filter of the tab is dropped: ' + count())
    await x.click(x.pick())
    check(x.opts()[3].getAttribute('aria-selected') === 'true', 'the tab\'s select marks the worktree picked in the panel')
    x.w.close()
    // One repo with a linked worktree is two rows: the select shows.
    const one = repoTab({ stubText: JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true }), repos: [REPOS[0]], wts: WTS, label: 'one repo with a worktree tab' })
    await one.open()
    check(one.pick()?.textContent === 'demo', 'one repo with a linked worktree gets the select')
    one.w.close()
  }

  // D36: a cut row shows its full name and its full folder path in a tooltip over the open list, on hover and on the
  // keyboard focus; the list is as wide as its longest row up to the width of the tab less 16 px; a row that does not
  // fit cuts its folder path first, at its start, and the short folder of a worktree never.
  {
    const LONGB = 'v0.1/repo-select-rows-show-their-full-text'
    const WTS = { 'orca-plugin': [{ id: 'w1::orca-plugin.worktrees/03', path: 'orca-plugin.worktrees/03', name: '03', branch: LONGB, head: 'ccccccc' }] }
    const y = repoTab({ stubText: JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true }), wts: WTS, label: 'D36 select tab' })
    await y.open()
    const css = y.d.querySelector('style').textContent
    // Every rule of exactly that selector, joined.
  const rule = (sel) => [...css.matchAll(new RegExp('\\n\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}', 'g'))].map((m) => m[1]).join(' ')
    const list = rule('.graph-repo-list')
    check(/width: max-content/.test(list) && /max-width: calc\(100vw - 16px\)/.test(list) && !/360px/.test(list),
      'the list is as wide as its longest row, up to the width of the tab less 16 px: ' + list.replace(/\s+/g, ' '))
    const p = rule('.graph-repo-opt .p'), nm = rule('.graph-repo-opt .nm'), wp = rule('.graph-repo-opt.wt-opt .p')
    check(/flex: 1 0 0;/.test(p) && /flex: 0 1 auto/.test(nm) && /min-width: calc\(18px \+ 4em\)/.test(p),
      'a row that does not fit cuts its folder path first (it starts at its least width, a few letters, and takes the free width), then its name')
    check(/direction: rtl/.test(p) && /text-overflow: ellipsis/.test(p), 'the folder path is cut at its start (a right-to-left box puts the "…" there)')
    check(/min-width: calc\(18px \+ 5em\)/.test(wp), 'the short folder of a worktree is never cut: it is narrower than the least width of the folder (5em): ' + wp.replace(/\s+/g, ' '))
    await y.click(y.pick())
    check(y.opts().length === 4 && y.opts().every((o) => o.querySelector('.p > span[dir="ltr"]')), 'each folder path is one left-to-right run, so it reads in its own order in the right-to-left box')
    check(y.opts().map((o) => o.dataset.path).join(',') === '/,orca-plugin,orca-plugin.worktrees/03,tmp/orca', 'each row holds its full folder path: ' + y.opts().map((o) => o.dataset.path).join(','))
    const wt = y.opts()[2]
    check(wt.querySelector('.p').textContent === '03', 'the worktree row shows its short folder')
    // jsdom has no layout: a cut text is one whose scrollWidth is larger than its clientWidth.
    const widths = (el, scroll, client) => { Object.defineProperty(el, 'scrollWidth', { value: scroll, configurable: true }); Object.defineProperty(el, 'clientWidth', { value: client, configurable: true }) }
    const tipOf = (el) => el && (el.getAttribute('title') ?? el.dataset.tip ?? null)
    const tipEl = () => y.d.getElementById('tip')
    widths(wt.querySelector('.nm'), 300, 120)
    wt.querySelector('.nm').dispatchEvent(new y.w.MouseEvent('mouseover', { bubbles: true }))
    check(tipOf(wt) === LONGB + '\norca-plugin.worktrees/03', 'a cut worktree row gets its full branch, then its full folder path, not only its folder name: ' + JSON.stringify(tipOf(wt)))
    await new Promise((r) => setTimeout(r, 300))
    check(tipEl()?.classList.contains('on') && tipEl().textContent === LONGB + '\norca-plugin.worktrees/03', 'the hover shows the tooltip with both lines: ' + JSON.stringify(tipEl()?.textContent))
    // The cause of Q38: the tooltip was drawn under the open list.
    const z = (el) => Number(y.w.getComputedStyle(el).zIndex)
    check(z(tipEl()) > z(y.list()), `the tooltip is drawn over the open list (z-index ${z(tipEl())} over ${z(y.list())})`)
    wt.dispatchEvent(new y.w.MouseEvent('mouseout', { bubbles: true, relatedTarget: y.d.body }))
    check(!tipEl().classList.contains('on'), 'the tooltip hides when the pointer leaves the row')
    // The keyboard: an arrow key onto a cut row shows its tooltip too; onto a row that fits, none.
    widths(y.opts()[3].querySelector('.nm'), 40, 40); widths(y.opts()[3].querySelector('.p'), 60, 60)
    y.opts()[1].focus()
    await y.key(y.d.activeElement, 'ArrowDown')
    check(y.d.activeElement === wt, 'ArrowDown moves to the worktree row')
    await new Promise((r) => setTimeout(r, 300))
    check(tipEl().classList.contains('on') && tipEl().textContent === LONGB + '\norca-plugin.worktrees/03', 'the keyboard focus on a cut row shows its tooltip: ' + JSON.stringify(tipEl().textContent))
    await y.key(y.d.activeElement, 'ArrowDown')
    await new Promise((r) => setTimeout(r, 300))
    check(y.d.activeElement === y.opts()[3] && !tipEl().classList.contains('on'), 'a row that fits shows no tooltip on the keyboard focus')
    y.w.close()
  }

  // Diff, blame and file history tabs keep the repo of their stub.
  for (const [kind, text] of [
    ['commit diff', JSON.stringify({ v: 1, workspaceId: 'w1::orca-plugin', hash: HASH })],
    ['blame', JSON.stringify({ v: 1, workspaceId: 'w1::orca-plugin', kind: 'blame', path: 'a.ts', rev: 'HEAD', tab: 'blame' })],
    ['file history', JSON.stringify({ v: 1, workspaceId: 'w1::orca-plugin', kind: 'blame', path: 'a.ts', rev: 'HEAD', tab: 'history' })]
  ]) {
    const k = repoTab({ stubText: text, active: 'orca-plugin', label: kind + ' tab' })
    await k.open()
    const m = k.calls.length
    await k.post('scm.activeRepoChanged', { workspaceId: 'w1', active: 'tmp/orca', id: 'w1::tmp/orca' })
    const moved = k.calls.filter(([, i]) => i && i.workspaceId && i.workspaceId !== 'w1::orca-plugin')
    check(k.calls.length === m && !moved.length && !k.calls.some(([c]) => c === 'scm.activeRepo') && !k.d.getElementById('graphRepoPick'), `a ${kind} tab keeps its repo when the active repo changes: ` + moved.map(([c, i]) => c + ' ' + i.workspaceId).join(', '))
    k.w.close()
  }
}

// ---- GitLanes: the command Open Commit Graph keeps the branch mode of an open graph tab (D10) ----
{
  const H2 = 'b'.repeat(40)
  const commits = [
    { hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: [], parents: [H2], subject: 'Fix price' },
    { hash: H2, short: 'bbbbbbb', author: 'Bob', date: '2 hours ago', refs: [], parents: [], subject: 'Add cart' }
  ]
  const modeTab = () => mount({
    files: [{ path: 'src/a.ts', status: 'M', added: 2, removed: 1 }],
    extra: {
      'scm.activeRepo': () => ({ workspaceId: 'w1', active: '', id: 'w1', repos: [{ id: 'w1', path: '', name: 'demo', isRoot: true }], truncated: false }),
      'scm.log': () => ({ commits, graph: commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 })) }),
      'scm.commitInfo': (i) => { const c = commits.find((x) => x.hash === i.hash); return { ...c, email: 'a@x.io', timestamp: 1700000000, message: c.subject } }
    }
  })
  const stubOf = (all) => JSON.stringify(all === undefined ? { v: 1, workspaceId: 'w1', kind: 'graph' } : { v: 1, workspaceId: 'w1', kind: 'graph', all })
  // The label of the branches menu (D32) names the scope.
  const scopeOn = (t) => ({ 'All branches': '1', 'Current branch': '0' })[t.d.querySelector('.g-branch-label')?.textContent]
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }

  // The panel button opened the tab in Current branch; the command writes a stub with no mode.
  let t = modeTab()
  await t.open(stubOf(false)); await settle()
  check(scopeOn(t) === '0' && t.calls.filter(([n]) => n === 'scm.log').at(-1)?.[1].all === false, 'a tab opened from a stub with all: false shows Current branch')
  let n = t.calls.length
  await t.open(stubOf()); await settle()
  check(t.calls.length === n && scopeOn(t) === '0', 'a stub of the same workspace with no all sends no request and the tab stays on Current branch: ' + t.calls.slice(n).map(([c]) => c).join(', '))
  t.w.close()

  // The user clicked Current branch in a tab on All branches: the command leaves the tab as it is.
  t = modeTab()
  await t.open(stubOf(true)); await settle()
  await t.menu('[data-act="graphScope"][data-all="0"]'); await settle()
  await t.click('.g-row[data-hash="' + H2 + '"]'); await settle()
  const pane = t.d.querySelector('.graph-pane')
  pane.scrollTop = 28
  const rowsBefore = [...t.d.querySelectorAll('.g-row')].map((r) => r.dataset.hash).join()
  n = t.calls.length
  await t.open(stubOf()); await settle()
  check(t.calls.length === n && scopeOn(t) === '0', 'after a click on Current branch a stub with no all keeps Current branch and sends nothing')
  check(t.d.querySelector('.graph-pane') === pane && pane.scrollTop === 28 && [...t.d.querySelectorAll('.g-row')].map((r) => r.dataset.hash).join() === rowsBefore &&
    t.d.querySelector('.g-row.sel')?.dataset.hash === H2 && t.d.querySelector('.graph-inspector .subject')?.textContent === 'Add cart', 'the list, its scrollTop and the selected commit stay as they were')

  // A stub with all: true (the panel button) still sets the mode and loads the list again.
  n = t.calls.length
  await t.open(stubOf(true)); await settle()
  const log = t.calls.slice(n).filter(([c]) => c === 'scm.log')
  check(scopeOn(t) === '1' && log.length === 1 && log[0][1].all === true, 'a stub with all: true switches a tab on Current branch to All branches and loads its list again')
  t.w.close()

  // A new tab from a stub with no mode shows all branches.
  t = modeTab()
  await t.open(stubOf()); await settle()
  check(t.calls.filter(([c]) => c === 'scm.log')[0]?.[1].all === true && scopeOn(t) === '1' && t.d.querySelectorAll('.g-row').length === 2, 'a new tab from a stub with no all asks scm.log with all: true')
  t.w.close()
}

// ---- GitLanes: the Commit Graph tab of a workspace folder with no Git repo (D11) ----
{
  const ONE = [{ id: 'w1', path: '', name: 'demo', isRoot: true }]
  const plainTab = (lang) => {
    const worker = { repos: [] }
    const t = mount({
      lang,
      extra: {
        'scm.activeRepo': () => ({ workspaceId: 'w1', active: '', id: 'w1', repos: worker.repos, truncated: false }),
        'scm.log': () => ({ commits: [{ hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: [], parents: [], subject: 'First' }], graph: [{ lane: 0, color: 0, top: [], bottom: [], width: 1 }] }),
        'scm.searchCommits': () => ({ items: [], hasMore: false })
      }
    })
    return Object.assign(t, { worker })
  }
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
  const stubText = JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph' })

  let t = plainTab()
  await t.open(stubText); await settle()
  const d = t.d
  check(d.querySelectorAll('.note').length === 1 && d.querySelector('.note').textContent === 'No Git repository in this folder.' && !d.querySelector('.note.err'), 'a folder with no repo shows one note No Git repository in this folder. and no error: ' + d.querySelector('#app').textContent)
  check(d.querySelector('.path-title')?.textContent === 'Commit Graph' && !d.getElementById('graphRepoPick') && !d.getElementById('graphQuery') && !d.querySelector('[data-act="graphScope"]') && !d.querySelector('.g-row') && !d.querySelector('.graph-inspector'), 'with no repo the header reads Commit Graph and the tab has no select, search, branch mode, rows or details pane')
  check(!t.calls.some(([c]) => c === 'scm.log' || c === 'scm.searchCommits'), 'with no repo the page asks no scm.log and no scm.searchCommits')
  // A repo is made; the tab comes back into view.
  t.worker.repos = ONE
  d.dispatchEvent(new t.w.Event('visibilitychange'))
  await settle()
  check(t.calls.some(([c, i]) => c === 'scm.log' && i.workspaceId === 'w1') && d.querySelectorAll('.g-row').length === 1 && !d.querySelector('.note') , 'when the tab comes back into view with a repo it reads the graph of that repo and shows its rows')
  check(d.querySelector('.g-repo')?.textContent === 'demo', 'with one repo the top bar shows the repo name: ' + d.querySelector('.g-repo')?.textContent)
  t.w.close()

  t = plainTab('zh-CN')
  await t.open(stubText); await settle()
  check(t.d.querySelector('.note')?.textContent === '此文件夹中没有 Git 仓库。', 'with uiLanguage zh-CN the note reads 此文件夹中没有 Git 仓库。: ' + t.d.querySelector('.note')?.textContent)
  t.w.close()

  // A folder that is a repo: the tab is as today.
  t = plainTab()
  t.worker.repos = ONE
  await t.open(stubText); await settle()
  check(t.d.querySelector('.g-repo')?.textContent === 'demo' && t.d.querySelectorAll('.g-row').length === 1, 'with one repo the tab names demo and shows its graph')
  t.w.close()
}

// ---- GitLanes: every branch label of a Commit Graph row, with a "+N" chip for the rest (D13) ----
{
  const H2 = 'b'.repeat(40), H3 = 'c'.repeat(40)
  const commits = [
    { hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: ['origin/main', 'tag: v1', 'feature/x', 'HEAD -> main'], refKinds: ['remote', 'tag', 'local', 'head'], parents: [H2], subject: 'Fix price' },
    { hash: H2, short: 'bbbbbbb', author: 'Bob', date: '2 hours ago', refs: ['feature/y', 'origin/feature/y', 'tag: v0'], refKinds: ['local', 'remote', 'tag'], parents: [H3], subject: 'Add cart' },
    { hash: H3, short: 'ccccccc', author: 'Cy', date: '3 hours ago', refs: [], refKinds: [], parents: [], subject: 'Init' }
  ]
  const ref = (name, category) => ({ id: name, name, category })
  const labelTab = (lang, store) => mount({
    files: [{ path: 'src/a.ts', status: 'M', added: 2, removed: 1 }], lang, store,
    extra: {
      'scm.log': () => ({ commits, graph: commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 })) }),
      'scm.searchCommits': () => ({
        items: [{ hash: HASH, short: 'aaaaaaa', author: 'Ada', email: 'a@x.io', timestamp: 1700000000, parents: [], subject: 'Fix price',
          refs: [ref('origin/main', 'remote branches'), ref('v1', 'tags'), ref('feature/x', 'branches'), ref('main', 'branches')] }],
        hasMore: false
      }),
      'scm.commitInfo': (i) => { const c = commits.find((x) => x.hash === i.hash); return { ...c, email: 'a@x.io', timestamp: 1700000000, message: c.subject } }
    }
  })
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
  // The steps pass in the With message layout (the first 3 labels) and in the Column layout (D12) at a width where 3 of the 4 fit.
  for (const store of [{ graphRefLayout: 'message' }, { graphRefLayout: 'column', graphRefWidth: 280 }]) {
    const t = labelTab(undefined, store)
    await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })); await settle()
    const d = t.d
    check(!!d.querySelector('.g-cell-refs') === (store.graphRefLayout === 'column'), 'the labels show in the ' + store.graphRefLayout + ' layout')
    const row = (h) => d.querySelector('.g-row[data-hash="' + h + '"]')
    const chips = (h) => [...row(h).querySelectorAll('.g-badge:not(.g-more)')]
    const labelsText = (h) => row(h).textContent.replace(/(Fix price|Add cart|Init).*$/, '')
    const more = (h) => row(h).querySelector('.g-more')
    const esc = async () => { d.body.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle() }
    check(chips(HASH).map((c) => c.textContent).join() === 'main,feature/x,origin/main' && more(HASH)?.textContent === '+1',
      'a row with 4 labels shows main, feature/x, origin/main and a chip +1: ' + labelsText(HASH))
    const [main, fx, om] = chips(HASH)
    check(main.classList.contains('head') && fx.classList.contains('local') && !fx.classList.contains('remote') && om.classList.contains('remote'),
      'the local branch feature/x has the look of a local branch, origin/main of a remote branch, main of the current branch')
    check(chips(HASH).every((c) => !c.hasAttribute('title')) && /\.g-badge \{[^}]*overflow: hidden;[^}]*text-overflow: ellipsis/.test(d.querySelector('style').textContent),
      'a chip has no title of its own (its full name shows on hover when cut, D28) and is cut with an ellipsis')
    check(more(HASH).title === 'Show all branches and tags', 'the chip +N has the tooltip Show all branches and tags')
    check(chips(H2).length === 3 && !more(H2) && chips(H3).length === 0 && !more(H3), 'a row with 3 labels or fewer shows no +N chip')

    await t.click('.g-row[data-hash="' + H2 + '"]'); await settle()
    check(d.querySelector('.g-row.sel')?.dataset.hash === H2, 'a click on the second row selects it')
    await t.click('.g-row[data-hash="' + HASH + '"] .g-more'); await settle()
    const list = () => d.getElementById('graphLabelsList')
    check([...(list()?.querySelectorAll('.g-badge') || [])].map((c) => c.textContent + ':' + c.className.split(' ')[1]).join() === 'main:head,feature/x:local,origin/main:remote,v1:tag',
      'a click on +1 lists the 4 labels of the row, one in each line, with their kinds: ' + list()?.textContent)
    check(d.querySelector('.g-row.sel')?.dataset.hash === H2 && d.querySelector('.graph-inspector .subject')?.textContent === 'Add cart' && more(HASH).getAttribute('aria-expanded') === 'true',
      'a click on +1 does not change the selected commit')
    await esc()
    check(!list() && d.querySelector('.graph-inspector') !== null && d.querySelector('.g-row.sel')?.dataset.hash === H2, 'Escape closes the list of labels and leaves the details pane as it is')
    await esc()
    check(!d.querySelector('.graph-inspector'), 'a second Escape closes the details pane (D6)')

    // A click outside the list, a scroll of the list of commits and the next load of the list close it.
    await t.click('.g-row[data-hash="' + HASH + '"] .g-more'); await settle()
    d.querySelector('.atlas-bar').dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true })); await settle()
    check(!list(), 'a click outside the list closes it')
    await t.click('.g-row[data-hash="' + HASH + '"] .g-more'); await settle()
    const pane = d.querySelector('.graph-pane')
    pane.scrollTop = 20; pane.dispatchEvent(new t.w.Event('scroll')); await settle()
    check(!list(), 'a scroll of the list of commits closes it')
    await t.click('.g-row[data-hash="' + HASH + '"] .g-more'); await settle()
    check(!!list(), 'a second click on +1 opens the list again')
    await t.click('[data-act="graphRefresh"]'); await settle()
    check(!list(), 'the next load of the list closes it')

    // A search result: the kinds come from the category of each label; the same +N rule.
    const q = d.getElementById('graphQuery'); q.value = 'Fix'; q.dispatchEvent(new t.w.Event('input', { bubbles: true }))
    q.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await settle()
    check(t.calls.some(([n]) => n === 'scm.searchCommits') && chips(HASH).map((c) => c.textContent + ':' + c.className.split(' ')[1]).join() === 'feature/x:local,main:local,origin/main:remote' && more(HASH)?.textContent === '+1',
      'a search result shows its chips with the kinds of their category and a chip +1: ' + row(HASH)?.textContent)
    t.w.close()
  }

  const zh = labelTab('zh-CN')
  await zh.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })); await settle()
  check(zh.d.querySelector('.g-more')?.title === '显示全部分支和标签', 'with the UI language Chinese the +N chip tooltip is 显示全部分支和标签')
  zh.w.close()
}

// ---- GitLanes: the Branches / Tags column, its layout switch and its width (D12) ----
{
  const H2 = 'b'.repeat(40), H3 = 'c'.repeat(40)
  const hex = (i) => i.toString(16).padStart(40, '9')
  const commits = [
    { hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: ['HEAD -> main', 'feature/x', 'origin/main', 'tag: v1'], refKinds: ['head', 'local', 'remote', 'tag'], parents: [H2], subject: 'Fix price' },
    { hash: H2, short: 'bbbbbbb', author: 'Bob', date: '2 hours ago', refs: [], refKinds: [], parents: [H3], subject: 'Add cart' },
    { hash: H3, short: 'ccccccc', author: 'Cy', date: '3 hours ago', refs: ['origin/dev'], refKinds: ['remote'], parents: [], subject: 'Init' },
    ...Array.from({ length: 20 }, (_, i) => ({ hash: hex(i), short: hex(i).slice(-7), author: 'Ada', date: '1 day ago', refs: [], refKinds: [], parents: [], subject: 'Old ' + i }))
  ]
  // Row 0 is on the lane with color index 2 and 1 lane wide; row 1 is 4 lanes wide; row 2 is on the lane with color index 1.
  const graph = commits.map((_, i) => ({ lane: 0, color: i === 0 ? 2 : i === 2 ? 1 : 0, top: [], bottom: [], width: i === 1 ? 4 : 1 }))
  const colTab = (store = {}, lang) => {
    const t = mount({
      files: [{ path: 'src/a.ts', status: 'M', added: 2, removed: 1 }], lang, store,
      extra: {
        'scm.log': () => ({ commits, graph }),
        'scm.commitInfo': (i) => { const c = commits.find((x) => x.hash === i.hash); return { ...c, email: 'a@x.io', timestamp: 1700000000, message: c.subject } }
      }
    })
    // jsdom has no layout: each .g-row is 28 px high at 28 px times its index (as in the steps of D8).
    const rowIndex = (el) => [...el.parentNode.children].filter((c) => c.classList.contains('g-row')).indexOf(el)
    Object.defineProperty(t.w.HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return this.classList.contains('g-row') ? 28 : 0 } })
    Object.defineProperty(t.w.HTMLElement.prototype, 'offsetTop', { configurable: true, get() { return this.classList.contains('g-row') ? 28 * rowIndex(this) : 0 } })
    return t
  }
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
  const stubText = JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })
  const logs = (t) => t.calls.filter(([n]) => n === 'scm.log').length
  const sets = (t, k) => t.calls.filter(([n, key]) => n === 'storage.set' && key === k)

  // Task 09: the column, 600 px wide so the 4 labels of row 0 fit.
  let t = colTab({ graphRefWidth: 600 })
  await t.open(stubText); await settle()
  let d = t.d
  const row = (h) => d.querySelector('.g-row[data-hash="' + h + '"]')
  const cells = (h) => [...row(h).children].slice(0, 3).map((c) => c.className.split(' ')[0])
  const refCell = (h) => row(h).querySelector('.g-cell-refs')
  const chipsOf = (h) => [...row(h).querySelectorAll('.g-badge:not(.g-more)')]
  const moreOf = (h) => row(h).querySelector('.g-more')
  check(d.querySelector('.g-head .g-group')?.getAttribute('aria-pressed') === 'false' &&
    [...d.querySelectorAll('.g-head .g-hc')].map((c) => c.textContent).join('|') === 'Graph|Branches / Tags|Message',
    'a new tab shows the Column layout with a header row Graph, Branches / Tags, Message: ' + d.querySelector('.g-head')?.textContent)
  check([HASH, H2, H3].every((h) => cells(h).join() === 'g-cell-graph,g-cell-refs,g-sub'), 'each row has the cells graph, labels, message in this order: ' + cells(HASH).join())
  const graphWidths = [...d.querySelectorAll('.g-cell-graph, .g-hgraph')].map((c) => c.style.width)
  check(graphWidths.length === commits.length + 1 && graphWidths.every((w) => w === '54px'), 'the graph cells of a 1-lane row and a 4-lane row have the width of 4 lanes, 54px: ' + [...new Set(graphWidths)].join())
  const dots = [...d.querySelectorAll('.g-row .g-cell-graph svg.g-lane circle')]
  check(dots.length === commits.length && dots.every((c) => c.getAttribute('stroke') === 'none' && c.getAttribute('fill')),
    'the dot of each row is a filled circle with no border (D42): ' + dots[0]?.outerHTML)
  const dotOf = (h) => row(h).querySelector('svg.g-lane circle').getAttribute('fill')
  check(dotOf(H2) === '#0085d9' && dotOf(H3) === '#d9008f', 'the first lane is #0085d9 and the second #d9008f (D43): ' + [H2, H3].map(dotOf).join())
  const icon = (c) => c.querySelector('svg.g-ico')?.dataset.icon
  const [cMain, cLocal, cRemote, cTag] = chipsOf(HASH)
  check(new Set([icon(cLocal), icon(cRemote), icon(cTag)]).size === 3 && icon(cRemote) === 'remote' && icon(cTag) === 'tag' && icon(cLocal) === 'branch',
    'the chips of a local branch, a remote branch and a tag have three different icons: ' + [cLocal, cRemote, cTag].map(icon).join())
  check([cMain, cLocal, cRemote, cTag].map((c) => c.textContent).join() === 'main,feature/x,origin/main,v1', 'the chip text is the name without HEAD -> and without tag: ' + chipsOf(HASH).map((c) => c.textContent).join())
  check([cLocal, cRemote, cTag].every((c) => /(^|;)\s*--lc:\s*#00d90a/i.test(c.getAttribute('style')) && c.classList.contains('lc')),
    'the chips of the row on the lane with color index 2 have the color GRAPH_COLORS[2] #00d90a: ' + cLocal.getAttribute('style'))
  check(cMain.classList.contains('head') && !cMain.classList.contains('lc') && !cMain.getAttribute('style'), 'the chip of the current branch has the class of the head mark')
  // The chip text is the lane color mixed with white, and with black on a light theme (D20), in both layouts.
  const css = d.querySelector('style').textContent
  const lightCss = css.slice(css.indexOf('@media (prefers-color-scheme: light)', css.indexOf('.g-badge.lc')))
  const darkMix = /\.g-badge\.lc \{ border-color: var\(--lc\); color: color-mix\(in srgb, var\(--lc\) (\d+)%, #fff\); \}/.exec(css.slice(0, css.length - lightCss.length))
  const lightMix = /^@media \(prefers-color-scheme: light\) \{[^@]*\.g-badge\.lc \{ border-color: var\(--lc\); color: color-mix\(in srgb, var\(--lc\) (\d+)%, #000\); \}/.exec(lightCss)
  check(darkMix?.[1] === '50' && lightMix?.[1] === '48' &&
    /^@media \(prefers-color-scheme: light\) \{[^@]*\.g-badge\.filled \{ background: #2563eb;[^}]*color: #fff/.test(lightCss),
    'the text of a lane chip is 50% of --lc with white, on a light theme 48% with black, its border is --lc, and the head chip is darker on a light theme: ' + lightCss.slice(0, 80))
  // WCAG contrast of the chip text on the chip: --hover over the page background, which the page mixes from Orca's card and text colors.
  const hoverPct = Number([...html.matchAll(/--hover: color-mix\(in srgb, var\(--orca-foreground\) (\d+)%, transparent\)/g)].at(-1)[1])
  const cardPct = Number(/:root:root \{ --orca-background: color-mix\(in srgb, var\(--orca-card\) (\d+)%, var\(--orca-foreground\)\)/.exec(html)[1])
  const rgb = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16))
  const mix = (a, b, pct) => a.map((v, i) => (v * pct + b[i] * (100 - pct)) / 100)
  const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
  const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
  const laneColors = /const GRAPH_COLORS = \[([^\]]*)\]/.exec(html)[1].match(/#[0-9a-f]{6}/g)
  const low = []
  for (const [theme, card, fg, end, pct] of [['dark', '#171717', '#f0f0f0', '#ffffff', darkMix?.[1]], ['light', '#ffffff', '#0a0a0a', '#000000', lightMix?.[1]]])
    for (const c of laneColors) {
      const r = contrast(mix(rgb(c), rgb(end), Number(pct)), mix(rgb(fg), mix(rgb(card), rgb(fg), cardPct), hoverPct))
      if (!(r >= 4.5)) low.push(`${theme} ${c} ${r.toFixed(2)}`)
    }
  check(laneColors.length === 12 && !low.length, 'the text of a chip in each of the 12 lane colors has a contrast of 4.5 or more on both themes: ' + low.join(', '))
  check(refCell(H2).children.length === 0 && refCell(H2).style.width === refCell(HASH).style.width && row(H2).children[2].classList.contains('g-sub') &&
    row(H2).querySelector('.g-cell-graph').style.width === row(HASH).querySelector('.g-cell-graph').style.width,
    'a row with no label has an empty labels cell of the same width, so its message starts at the same place')
  await t.stored('graphRefWidth', 80); await settle()
  check(chipsOf(HASH).length === 1 && moreOf(HASH)?.textContent === '+3' && chipsOf(HASH)[0].textContent === 'main' && refCell(HASH).style.width === '80px',
    'with a column of 80 px a row with 4 labels shows 1 chip and +3: ' + refCell(HASH).textContent)
  await t.stored('graphRefWidth', 600); await settle()
  check(chipsOf(HASH).length > 1 && (!moreOf(HASH) || Number(moreOf(HASH).textContent.slice(1)) < 3), 'with a column of 600 px the same row shows more chips and a smaller N: ' + refCell(HASH).textContent)
  t.w.close()

  // Task 10: the switch, since D32 in the Settings menu and in the header row (task 17 has its own steps).
  t = colTab()
  await t.open(stubText); await settle()
  d = t.d
  check(d.querySelector('.g-hrefs .g-group')?.getAttribute('aria-pressed') === 'false', 'a new tab shows the Column layout: the group button of the header row is off')
  await t.click('.g-row[data-hash="' + H3 + '"]'); await settle()
  const pane = () => d.querySelector('.graph-pane')
  pane().scrollTop = 56
  let n = logs(t)
  await t.menu('[data-act="graphRefLayout"][data-layout="message"]'); await settle()
  const r0 = row(HASH)
  check(d.querySelector('.g-head .g-hgrouped') && !d.querySelector('.g-hrefs') && !d.querySelector('.g-cell-refs') && r0.querySelector('.g-badges') && r0.querySelector('.g-badges').compareDocumentPosition(r0.querySelector('.g-sub')) & t.w.Node.DOCUMENT_POSITION_FOLLOWING,
    'a click on With message shows the labels before the message, with the grouped header row and no labels cell')
  const msgChips = [...r0.querySelectorAll('.g-badges .g-badge:not(.g-more)')]
  check(msgChips.length && msgChips.every((c) => c.classList.contains('head') ? !c.classList.contains('lc') : c.classList.contains('lc') && /--lc:\s*#/i.test(c.getAttribute('style'))),
    'in the With message layout a chip also takes its lane color from --lc, so a light theme makes its text darker: ' + msgChips.map((c) => c.className).join())
  check(sets(t, 'graphRefLayout').map(([, , v]) => v).join() === 'message', 'a click on With message calls orca.storage.set(graphRefLayout, message)')
  check(logs(t) === n && pane().scrollTop === 56 && d.querySelector('.g-row.sel')?.dataset.hash === H3 && d.querySelector('.graph-inspector .subject')?.textContent === 'Init',
    'a switch of the layout loads nothing, keeps the commit at the top of the view in place and keeps the selected commit: ' + pane().scrollTop)
  await t.menu('[data-act="graphRefLayout"][data-layout="column"]'); await settle()
  check(d.querySelector('.g-head .g-hrefs') && pane().scrollTop === 56 && d.querySelector('.g-row.sel')?.dataset.hash === H3, 'a switch back to Column keeps the place and the selected commit')

  // The drag of the edge of the header cell Branches / Tags.
  const drag = async (dx, { end = true } = {}) => {
    const edge = d.querySelector('.g-head .g-resize')
    edge.dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 300 }))
    for (const step of [0.4, 1]) d.dispatchEvent(new t.w.MouseEvent('mousemove', { bubbles: true, clientX: 300 + Math.round(dx * step) }))
    if (end) { d.dispatchEvent(new t.w.MouseEvent('mouseup', { bubbles: true, clientX: 300 + dx })); await settle() }
  }
  const widths = () => [...new Set([...d.querySelectorAll('.g-cell-refs, .g-hrefs')].map((c) => c.style.width))]
  const before = sets(t, 'graphRefWidth').length
  await drag(50, { end: false })
  check(widths().join() === '270px' && sets(t, 'graphRefWidth').length === before, 'during a drag of 50 px the column follows in every row and nothing is stored yet: ' + widths().join())
  d.dispatchEvent(new t.w.MouseEvent('mouseup', { bubbles: true, clientX: 350 })); await settle()
  check(widths().join() === '270px' && sets(t, 'graphRefWidth').map(([, , v]) => v).join() === '270', 'the drag ends: the column is 270 px in every row and orca.storage.set(graphRefWidth, 270) is called one time: ' + sets(t, 'graphRefWidth').length)
  check(d.querySelector('.g-resize')?.closest('.g-hrefs') && /\.g-resize \{[^}]*cursor: col-resize/.test(d.querySelector('style').textContent), 'the edge is on the header cell Branches / Tags and shows the column resize cursor')
  await drag(-1000)
  check(widths().join() === '80px', 'a drag never makes the column narrower than 80 px: ' + widths().join())
  await drag(2000)
  check(widths().join() === '600px', 'a drag never makes the column wider than 600 px: ' + widths().join())
  d.querySelector('.g-resize').dispatchEvent(new t.w.MouseEvent('dblclick', { bubbles: true })); await settle()
  check(widths().join() === '220px' && sets(t, 'graphRefWidth').at(-1)[2] === 220, 'a double click on the edge sets 220 px')

  // Another tab changed the stored layout or width: this tab follows, with no new load, in place.
  pane().scrollTop = 84
  n = logs(t)
  await t.stored('graphRefLayout', 'message'); await settle()
  check(!d.querySelector('.g-head .g-hrefs') && d.querySelector('.g-badges') && logs(t) === n && pane().scrollTop === 84, 'a stored graphRefLayout change shows the With message layout with no new scm.log, in place')
  await t.stored('graphRefLayout', 'column'); await t.stored('graphRefWidth', 300); await settle()
  check(widths().join() === '300px' && logs(t) === n && pane().scrollTop === 84, 'a stored graphRefWidth change sets the width with no new scm.log, in place: ' + widths().join())
  t.w.close()

  // A tab that opens with stored values.
  t = colTab({ graphRefLayout: 'message' })
  await t.open(stubText); await settle()
  check(t.d.querySelector('.g-head .g-hgrouped') && !t.d.querySelector('.g-cell-refs') && t.d.querySelector('.g-group')?.getAttribute('aria-pressed') === 'true', 'a tab that opens with graphRefLayout message shows the With message layout')
  t.w.close()
  t = colTab({ graphRefLayout: 'column', graphRefWidth: 300 })
  await t.open(stubText); await settle()
  check([...t.d.querySelectorAll('.g-cell-refs')].every((c) => c.style.width === '300px'), 'a tab that opens with graphRefWidth 300 in the Column layout has labels cells 300 px wide')
  t.w.close()

  const zh = colTab({}, 'zh-CN')
  await zh.open(stubText); await settle()
  check([...zh.d.querySelectorAll('.g-head .g-hc')].map((c) => c.textContent).join('|') === '图谱|分支 / 标签|消息' &&
    zh.d.querySelector('.g-group')?.title === '将分支 / 标签与消息合并显示',
    'with the UI language Chinese the header row and its group button are in Chinese')
  zh.w.close()

  // Task 11 (D18): a narrow list. jsdom has no layout: the test gives the width of the list (clientWidth of .graph-pane).
  let listW = 0
  const narrowTab = async (store) => {
    const nt = colTab(store)
    Object.defineProperty(nt.w.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.classList.contains('graph-pane') ? listW : 0 } })
    await nt.open(stubText); await settle()
    return nt
  }
  const resize = async (nt, w) => { listW = w; nt.w.dispatchEvent(new nt.w.Event('resize')); await tick(); await tick() }
  const visible = (nt, el) => !!el && nt.w.getComputedStyle(el).display !== 'none'
  /** What the first row shows: its hash, author and date cells, the width of its labels cell and of the header cell, the room of the message. */
  const look = (nt) => {
    const r = nt.d.querySelector('.g-row'), list = nt.d.querySelector('.graph-list')
    return {
      sha: visible(nt, r.querySelector('.g-sha')), author: visible(nt, r.querySelector('.g-author')), date: visible(nt, r.querySelector('.g-date')),
      ref: parseInt(r.querySelector('.g-cell-refs')?.style.width), head: parseInt(nt.d.querySelector('.g-hrefs')?.style.width),
      msg: list.dataset.msgRoom == null ? null : Number(list.dataset.msgRoom)
    }
  }
  t = await narrowTab({ graphRefWidth: 220 })
  d = t.d
  await resize(t, 1200)
  let L = look(t)
  check(L.sha && L.author && L.date && L.ref === 220 && L.head === 220 && L.msg >= 120, 'a wide list shows every cell and the labels cell has the stored width 220 px: ' + JSON.stringify(L))
  // From wide to narrow: the labels cell shrinks before any cell hides, then the hash hides, then the author; the date always shows.
  const seen = []
  let shrankFirst = false, msgOk = true
  for (let w = 1200; w >= 240; w -= 20) {
    await resize(t, w)
    L = look(t)
    const state = (L.sha ? 'S' : '') + (L.author ? 'A' : '') + 'D'
    if (seen.at(-1) !== state) seen.push(state)
    if (!L.date) msgOk = false
    if (L.sha && L.ref < 220) {
      shrankFirst = true
      if (!(L.msg >= 120 && L.ref >= 80 && L.head === L.ref)) msgOk = false
    }
  }
  check(seen.join() === 'SAD,AD,D', 'a narrower list hides the hash first, then the author, and the date always shows: ' + seen.join())
  check(shrankFirst && msgOk, 'at a width where the row does not fit, the message keeps at least 120 px and the labels cell and its header cell shrink, not below 80 px')
  await resize(t, 500)
  L = look(t)
  check(L.sha && L.author && L.msg >= 120 && L.ref < 220 && L.ref >= 80 && L.head === L.ref && sets(t, 'graphRefWidth').length === 0,
    'at 500 px the message has at least 120 px, the labels cell and its header are narrower than 220 px and at least 80 px, and orca.storage.set(graphRefWidth) is not called: ' + JSON.stringify(L))
  check([...d.querySelectorAll('.g-cell-refs')].every((c) => c.style.width === L.ref + 'px'), 'every labels cell has the same narrow width')
  await resize(t, 1200)
  L = look(t)
  check(L.sha && L.author && L.date && L.ref === 220 && L.head === 220 && [...d.querySelectorAll('.g-row')].every((r) => visible(t, r.querySelector('.g-sha')) && visible(t, r.querySelector('.g-author'))),
    'at the wide width again every cell shows and the labels cell has the stored width: ' + JSON.stringify(L))
  // D8: a change of the width keeps the commit at the top of the view in place.
  pane().scrollTop = 84
  n = logs(t)
  await resize(t, 400)
  check(pane().scrollTop === 84 && logs(t) === n && !look(t).sha, 'a narrower list keeps the commit at the top of the view in place, with no new scm.log: ' + pane().scrollTop)
  await resize(t, 1100)
  check(pane().scrollTop === 84 && look(t).sha, 'a wider list keeps the commit at the top of the view in place: ' + pane().scrollTop)
  t.w.close()

  // The With message layout: the date stays in view, the hash hides, then the author.
  t = await narrowTab({ graphRefLayout: 'message' })
  d = t.d
  await resize(t, 1200)
  L = look(t)
  check(L.sha && L.author && L.date && !d.querySelector('.g-cell-refs'), 'a wide list in the With message layout shows every cell')
  const seenMsg = []
  let dateMsg = true
  for (let w = 1200; w >= 200; w -= 20) {
    await resize(t, w)
    L = look(t)
    const state = (L.sha ? 'S' : '') + (L.author ? 'A' : '') + 'D'
    if (seenMsg.at(-1) !== state) seenMsg.push(state)
    if (!L.date) dateMsg = false
  }
  check(seenMsg.join() === 'SAD,AD,D' && dateMsg, 'in the With message layout a narrower list hides the hash first, then the author, and the date always shows: ' + seenMsg.join())
  t.w.close()
}

// ---- GitLanes: worktree and current branch chips (D26) ----
{
  const H2 = 'b'.repeat(40), H3 = 'c'.repeat(40)
  const commits = (head) => [
    { hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: [head === 'main' ? 'HEAD -> main' : 'main', 'origin/main'], refKinds: [head === 'main' ? 'head' : 'local', 'remote'], parents: [H2], subject: 'Fix price' },
    { hash: H2, short: 'bbbbbbb', author: 'Bob', date: '2 hours ago', refs: [head === 'feat-login' ? 'HEAD -> feat-login' : 'feat-login', 'no-flash'], refKinds: [head === 'feat-login' ? 'head' : 'local', 'local'], parents: [H3], subject: 'Add cart' },
    { hash: H3, short: 'ccccccc', author: 'Cy', date: '3 hours ago', refs: ['tag: v0'], refKinds: ['tag'], parents: [], subject: 'Init' }
  ]
  const MAIN = { path: '/repo', name: 'repo', branch: 'main', head: HASH, detached: false, isMain: true }
  const WT1 = { path: '/repo.worktrees/wt1', name: 'wt1', branch: 'feat-login', head: H2, detached: false, isMain: false }
  const WT3 = { path: '/repo.worktrees/03', name: '03', branch: null, head: H3, detached: true, isMain: false }
  const wtTab = (store = {}, head = 'main', worktrees = [MAIN, WT1, WT3]) => {
    const list = commits(head)
    const t = mount({
      files: [{ path: 'src/a.ts', status: 'M', added: 2, removed: 1 }], store,
      extra: {
        'scm.log': (i) => ({ commits: list, graph: list.map(() => ({ lane: 0, color: 1, top: [], bottom: [], width: 1 })), ...(i.worktrees ? { worktrees: t.worktrees } : {}) }),
        'scm.commitInfo': (i) => { const c = list.find((x) => x.hash === i.hash); return { ...c, email: 'a@x.io', timestamp: 1700000000, message: c.subject } }
      }
    })
    t.worktrees = worktrees
    return t
  }
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
  const stubText = JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })
  const TIP = 'Worktree: wt1\n/repo.worktrees/wt1'
  for (const store of [{ graphRefLayout: 'column', graphRefWidth: 600 }, { graphRefLayout: 'message' }]) {
    const L = store.graphRefLayout
    const t = wtTab(store)
    await t.open(stubText); await settle()
    const d = t.d
    check(t.calls.filter(([n]) => n === 'scm.log').every(([, i]) => i.worktrees === true), L + ': the tab asks scm.log for the worktree list')
    const row = (h) => d.querySelector('.g-row[data-hash="' + h + '"]')
    const chips = (h) => [...row(h).querySelectorAll('.g-badge:not(.g-more)')]
    const chip = (h, name) => chips(h).find((c) => c.textContent === name)
    const parts = (c) => [...c.children].map((e) => e.classList.contains('g-wt') ? 'wt:' + e.querySelector('svg')?.dataset.icon : e.tagName === 'svg' ? 'ico:' + e.dataset.icon : e.className)
    // Task 13, box 1: the worktree part on the left: the worktree icon, the divider, then the branch icon and name.
    const fl = chip(H2, 'feat-login')
    check(fl && fl.classList.contains('wt') && parts(fl).join() === 'wt:worktree,ico:branch,g-name' && fl.querySelector('.g-wt').getAttribute('title') === TIP,
      L + ': a branch of a linked worktree starts with the worktree icon, then the branch icon and name; its worktree part has the tooltip Worktree: wt1 and the path: ' + parts(fl || d.body).join())
    check(!fl.hasAttribute('title') && fl.classList.contains('lc') && !fl.classList.contains('filled'), L + ': the worktree chip keeps its lane color, with no title of its own (D28)')
    const nf = chip(H2, 'no-flash')
    check(nf && !nf.querySelector('.g-wt') && parts(nf).join() === 'ico:branch', L + ': a plain branch has no worktree mark')
    // Task 13, box 2: a detached linked worktree has a chip of its own; the main checkout has no mark.
    const wt3 = chip(H3, '03')
    check(wt3 && wt3.classList.contains('worktree') && wt3.querySelector('svg.g-ico')?.dataset.icon === 'worktree' && wt3.title === 'Worktree: 03\n/repo.worktrees/03' && !wt3.classList.contains('lc'),
      L + ': a detached linked worktree has a chip with the worktree icon and its folder name, with the worktree tooltip: ' + row(H3).textContent)
    check(!chip(HASH, 'main').querySelector('.g-wt') && !d.querySelector('.g-row .g-badge[title^="Worktree: repo"]') && !row(HASH).textContent.includes('repo'),
      L + ': the main checkout gets no worktree mark')
    // Task 13, box 3: the HEAD -> chip is filled; the other chips are not.
    const filled = [...d.querySelectorAll('.g-row .g-badge.filled')]
    check(filled.length === 1 && filled[0].textContent === 'main' && filled[0].classList.contains('head'), L + ': only the HEAD -> chip has the filled class: ' + filled.map((c) => c.textContent).join())
    t.w.close()
  }
  // The +N list shows the worktree marks too.
  {
    const t = wtTab({ graphRefLayout: 'column', graphRefWidth: 80 })
    await t.open(stubText); await settle()
    await t.click('.g-row[data-hash="' + H2 + '"] .g-more'); await settle()
    const fl = [...(t.d.getElementById('graphLabelsList')?.querySelectorAll('.g-badge') || [])].find((c) => c.textContent === 'feat-login')
    check(fl && fl.firstElementChild?.classList.contains('g-wt') && fl.querySelector('.g-wt').getAttribute('title') === TIP, 'the list of every label shows the worktree mark at the left of the chip')
    t.w.close()
  }
  // The tab shows the linked worktree: its current branch is filled, with the worktree part at its left.
  {
    const t = wtTab({ graphRefLayout: 'column', graphRefWidth: 600 }, 'feat-login')
    await t.open(stubText); await settle()
    const d = t.d
    const filled = [...d.querySelectorAll('.g-row .g-badge.filled')]
    check(filled.length === 1 && filled[0].textContent === 'feat-login' && filled[0].firstElementChild?.classList.contains('g-wt') && !filled[0].classList.contains('lc'),
      'the current branch of the worktree the tab shows is filled, with the worktree part at its left')
    const css = d.querySelector('style').textContent
    check(/\.g-badge\.filled \{ background: #3b82f6;[^}]*color: #fff/.test(css) && /\.g-badge \.g-wt \{[^}]*border-right: 1px solid currentColor/.test(css),
      'the filled chip is blue #3b82f6 with white text, and the worktree part ends with a 1 px divider')
    // Refresh reads the worktree list again: a removed worktree loses its mark.
    t.worktrees = [MAIN, WT3]
    await t.click('[data-act="graphRefresh"]'); await settle()
    check(!d.querySelector('.g-row .g-wt') && d.querySelector('.g-row .g-badge.filled')?.textContent === 'feat-login', 'after Refresh a removed worktree has no mark')
    t.w.close()
  }
}

// ---- GitLanes: one chip for a detached HEAD (D35) ----
{
  const H2 = 'b'.repeat(40), H3 = 'c'.repeat(40)
  const MAIN = { path: '/repo', name: 'repo', branch: 'main', head: HASH, detached: false, isMain: true }
  const WT1 = { path: '/repo.worktrees/wt1', name: 'wt1', branch: null, head: H2, detached: true, isMain: false }
  const WT3 = { path: '/repo.worktrees/03', name: '03', branch: null, head: H3, detached: true, isMain: false }
  const REPOS = [{ id: 'w1', path: '', name: 'repo', isRoot: true }]
  const ROWS = [{ id: 'w1::wt1', path: 'wt1', name: 'wt1', head: 'bbbbbbb' }, { id: 'w1::03', path: '03', name: '03', head: 'ccccccc' }]
  // `headAt`: the commit with git's plain `HEAD` label in the folder the graph is read in; `shown`: the id of the repo
  // or worktree the tab shows, as the worker's `scm.activeRepo` gives it.
  const detachedTab = ({ headAt, worktrees, shown, store = { graphRefLayout: 'column', graphRefWidth: 600 } }) => {
    const refs = (h, rest, kinds) => (h === headAt ? { refs: ['HEAD', ...rest], refKinds: ['head', ...kinds] } : { refs: rest, refKinds: kinds })
    const list = [
      { hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', ...refs(HASH, ['main', 'origin/main'], ['local', 'remote']), parents: [H2], subject: 'Fix price' },
      { hash: H2, short: 'bbbbbbb', author: 'Bob', date: '2 hours ago', ...refs(H2, ['feat-login'], ['local']), parents: [H3], subject: 'Add cart' },
      { hash: H3, short: 'ccccccc', author: 'Cy', date: '3 hours ago', ...refs(H3, ['tag: v0'], ['tag']), parents: [], subject: 'Init' }
    ]
    const t = mount({
      store,
      extra: {
        'scm.activeRepo': () => ({ workspaceId: 'w1', active: shown === 'w1' ? '' : shown.slice(4), id: shown, repos: structuredClone(REPOS), truncated: false }),
        'scm.repos': () => ({ repos: REPOS.map((r) => ({ ...r, worktrees: structuredClone(ROWS) })), truncated: false }),
        'scm.log': (i) => ({ commits: list, graph: list.map(() => ({ lane: 0, color: 1, top: [], bottom: [], width: 1 })), ...(i.worktrees ? { worktrees } : {}) }),
        'scm.commitInfo': (i) => { const c = list.find((x) => x.hash === i.hash); return { ...c, email: 'a@x.io', timestamp: 1700000000, message: c.subject } }
      }
    })
    t.stub = JSON.stringify({ v: 1, workspaceId: shown, kind: 'graph', all: true })
    return t
  }
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
  const view = (d) => {
    const row = (h) => d.querySelector('.g-row[data-hash="' + h + '"]')
    const chips = (h) => [...row(h).querySelectorAll('.g-badge:not(.g-more)')]
    const parts = (c) => [...c.children].map((e) => e.classList.contains('g-wt') ? 'wt:' + e.querySelector('svg')?.dataset.icon : e.tagName === 'svg' ? 'ico:' + e.dataset.icon : e.className)
    const filled = () => [...d.querySelectorAll('.g-row .g-badge.filled')]
    return { row, chips, parts, filled, chip: (h, name) => chips(h).find((c) => c.textContent === name) }
  }
  const TIP1 = 'Worktree: wt1\n/repo.worktrees/wt1'
  // Task 20, box 1: the tab shows a linked worktree with a detached HEAD: one chip on its HEAD commit, in both layouts.
  for (const store of [{ graphRefLayout: 'column', graphRefWidth: 600 }, { graphRefLayout: 'message' }]) {
    const L = store.graphRefLayout
    const t = detachedTab({ headAt: H2, worktrees: [MAIN, WT1, WT3], shown: 'w1::wt1', store })
    await t.open(t.stub); await settle()
    const v = view(t.d)
    const hd = v.chip(H2, 'HEAD')
    check(hd && hd.classList.contains('head') && hd.classList.contains('filled') && hd.classList.contains('wt') && v.parts(hd).join() === 'wt:worktree,ico:branch,g-name' && hd.querySelector('.g-wt').getAttribute('title') === TIP1 && !hd.classList.contains('lc'),
      L + ': the HEAD of the detached worktree the tab shows is one filled HEAD chip, the worktree icon and the divider at its left: ' + (hd ? v.parts(hd).join() : v.row(H2).textContent))
    check(!v.row(H2).querySelector('.g-badge.worktree') && !v.chip(H2, 'wt1') && v.row(H2).querySelectorAll('[title^="Worktree: wt1"]').length === 1,
      L + ': no dim worktree chip for the folder the tab shows: ' + v.chips(H2).map((c) => c.textContent).join())
    check(v.filled().length === 1 && v.filled()[0] === hd, L + ': the HEAD chip is the only filled chip: ' + v.filled().map((c) => c.textContent).join())
    const wt3 = v.chip(H3, '03')
    check(wt3 && wt3.classList.contains('worktree') && !wt3.classList.contains('filled'), L + ': another detached linked worktree keeps its dim chip')
    t.w.close()
  }
  // The "+N" list of the row shows the one chip too.
  {
    const t = detachedTab({ headAt: H2, worktrees: [MAIN, WT1, WT3], shown: 'w1::wt1', store: { graphRefLayout: 'column', graphRefWidth: 80 } })
    await t.open(t.stub); await settle()
    await t.click('.g-row[data-hash="' + H2 + '"] .g-more'); await settle()
    const items = [...(t.d.getElementById('graphLabelsList')?.querySelectorAll('.g-badge') || [])]
    const hd = items.find((c) => c.textContent === 'HEAD')
    check(hd && hd.classList.contains('filled') && hd.firstElementChild?.classList.contains('g-wt') && !items.some((c) => c.classList.contains('worktree')),
      'the list of every label shows the one filled HEAD chip with its worktree part, and no dim chip for the folder: ' + items.map((c) => c.textContent).join())
    t.w.close()
  }
  // Task 20, box 2: the tab shows the main checkout with a detached HEAD: a filled HEAD chip with no worktree part; the
  // detached linked worktrees the tab does not show keep their dim chips, never filled.
  {
    const MAIN_D = { ...MAIN, branch: null, head: HASH, detached: true }
    const t = detachedTab({ headAt: HASH, worktrees: [MAIN_D, WT1, WT3], shown: 'w1' })
    await t.open(t.stub); await settle()
    const v = view(t.d)
    const hd = v.chip(HASH, 'HEAD')
    check(hd && hd.classList.contains('head') && hd.classList.contains('filled') && !hd.querySelector('.g-wt') && !v.row(HASH).querySelector('.g-badge.worktree'),
      'the detached HEAD of the main checkout is a filled HEAD chip with no worktree part: ' + v.row(HASH).textContent)
    const wt1 = v.chip(H2, 'wt1'), wt3 = v.chip(H3, '03')
    check(wt1 && wt1.classList.contains('worktree') && wt1.title === TIP1 && wt3 && wt3.classList.contains('worktree'),
      'a detached linked worktree the tab does not show keeps its dim chip: ' + v.row(H2).textContent + ' / ' + v.row(H3).textContent)
    check(v.filled().length === 1 && v.filled()[0] === hd, 'a detached HEAD of another checkout is never filled: ' + v.filled().map((c) => c.textContent).join())
    t.w.close()
  }
  // The main checkout and a linked worktree detached at the same commit: the repo select's row says which one the tab shows.
  for (const shown of ['w1', 'w1::wt1']) {
    const MAIN_D = { ...MAIN, branch: null, head: H2, detached: true }
    const t = detachedTab({ headAt: H2, worktrees: [MAIN_D, WT1, WT3], shown })
    await t.open(t.stub); await settle()
    const v = view(t.d)
    const hd = v.chip(H2, 'HEAD')
    const inWt = shown !== 'w1'
    check(hd && hd.classList.contains('filled') && !!hd.querySelector('.g-wt') === inWt && !!v.chip(H2, 'wt1') === !inWt && v.filled().length === 1,
      shown + ': with the main checkout and wt1 both detached at one commit, the HEAD chip ' + (inWt ? 'has the worktree part and wt1 no dim chip' : 'has no worktree part and wt1 keeps its dim chip') + ': ' + v.chips(H2).map((c) => c.className + ':' + c.textContent).join())
    t.w.close()
  }
}

// ---- GitLanes: full text on hover (D28) ----
{
  const H2 = 'b'.repeat(40)
  const LONG = 'v0.1.x/a-branch-with-a-very-long-name'
  const MSG = 'Fix the price of every item in the cart when the currency changes'
  const REPOS_FT = [
    { id: 'w1', path: '', name: 'demo', isRoot: true },
    { id: 'w1::deep/a-repository-with-a-very-long-name', path: 'deep/a-repository-with-a-very-long-name', name: 'a-repository-with-a-very-long-name', isRoot: false }
  ]
  const commits = [
    { hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: ['HEAD -> main', LONG], refKinds: ['head', 'local'], parents: [H2], subject: MSG },
    { hash: H2, short: 'bbbbbbb', author: 'Bob', date: '2 hours ago', refs: [], refKinds: [], parents: [], subject: 'Root', message: 'Root\n\nThe first commit' }
  ]
  const t = mount({
    files: [{ path: 'src/deep/folder/with/a/long/path/file.ts', status: 'M', added: 1, removed: 0 }], store: { graphRefLayout: 'column', graphRefWidth: 600 },
    extra: {
      'scm.activeRepo': () => ({ workspaceId: 'w1', active: '', id: 'w1', repos: REPOS_FT, truncated: false }),
      'scm.log': () => ({ commits, graph: commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 })) }),
      'scm.commitInfo': (i) => { const c = commits.find((x) => x.hash === i.hash); return { ...c, email: 'a@x.io', timestamp: 1700000000, message: c.message || c.subject } }
    }
  })
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })); await settle()
  const d = t.d
  // jsdom has no layout: a cut text is one whose scrollWidth is larger than its clientWidth.
  const widths = (el, scroll, client) => { Object.defineProperty(el, 'scrollWidth', { value: scroll, configurable: true }); Object.defineProperty(el, 'clientWidth', { value: client, configurable: true }) }
  const hover = (el) => el.dispatchEvent(new t.w.MouseEvent('mouseover', { bubbles: true }))
  // The tooltip code moves a title into data-tip when it shows it.
  const tipOf = (el) => el && (el.getAttribute('title') ?? el.dataset.tip ?? null)
  const row = (h) => d.querySelector('.g-row[data-hash="' + h + '"]')
  const chip = (name) => [...row(HASH).querySelectorAll('.g-badge')].find((c) => c.textContent === name)
  check(chip('main') && chip(LONG) && !chip('main').hasAttribute('title') && !chip(LONG).hasAttribute('title') && !row(HASH).querySelector('.g-sub').hasAttribute('title'),
    'before a hover, the chips and a message with no body have no title')

  // A cut chip and a cut message get their full text; a chip that fits gets none.
  widths(chip(LONG), 260, 90); widths(chip('main'), 40, 40)
  hover(chip(LONG))
  check(tipOf(chip(LONG)) === LONG, 'a cut branch chip gets its full name as its title: ' + tipOf(chip(LONG)))
  hover(chip('main'))
  check(tipOf(chip('main')) === null, 'a chip that fits gets no title')
  const sub = row(HASH).querySelector('.g-sub')
  widths(sub, 500, 200)
  hover(sub)
  check(tipOf(sub) === MSG, 'a cut commit message gets its full text as its title: ' + tipOf(sub))
  await new Promise((r) => setTimeout(r, 300))
  check(d.getElementById('tip')?.querySelector('.tip-body')?.textContent === MSG, 'the hover shows the full message in the tooltip of the message')
  sub.dispatchEvent(new t.w.MouseEvent('mouseout', { bubbles: true, relatedTarget: d.body }))
  widths(sub, 200, 200)
  hover(sub)
  check(tipOf(sub) === null, 'a message that fits after a change of the width loses the title the hover gave it')

  // An element with its own title keeps it: a message with a body keeps its whole message.
  const sub2 = row(H2).querySelector('.g-sub')
  widths(sub2, 300, 20)
  hover(sub2)
  check(tipOf(sub2) === 'Root\n\nThe first commit', 'a message with a body keeps its own title, the whole message: ' + JSON.stringify(tipOf(sub2)))

  // The details pane: a cut file path gets its full path; the Close button keeps its own title.
  await t.click('.g-row[data-hash="' + HASH + '"]'); await settle()
  const p = d.querySelector('.gi-file .p')
  check(p && !p.hasAttribute('title'), 'a file path of the details pane has no title of its own')
  widths(p, 400, 100)
  hover(p)
  check(tipOf(p) === 'src/deep/folder/with/a/long/path/file.ts', 'a cut file path of the details pane gets its full path: ' + tipOf(p))
  const close = d.querySelector('[data-act="graphCloseDetails"]')
  widths(close, 100, 10)
  hover(close)
  check(tipOf(close) === 'Close details', 'an element with its own title keeps it: ' + tipOf(close))

  // The repo select of the header: a row with a cut name shows the name, then the path; a row that fits shows none.
  await t.click('#graphRepoPick'); await settle()
  const opts = [...d.querySelectorAll('#graphRepoList .graph-repo-opt')]
  check(opts.length === 2, 'the repo select lists 2 repos')
  if (opts.length === 2) {
    widths(opts[1].querySelector('.nm'), 300, 120)
    hover(opts[1].querySelector('.nm'))
    check(tipOf(opts[1]) === 'a-repository-with-a-very-long-name\ndeep/a-repository-with-a-very-long-name', 'a repo select row with a cut name gets the name, then the path on a second line: ' + JSON.stringify(tipOf(opts[1])))
    widths(opts[0].querySelector('.nm'), 40, 40); widths(opts[0].querySelector('.p'), 10, 10)
    hover(opts[0].querySelector('.p'))
    check(tipOf(opts[0]) === null, 'a repo select row whose name and path fit gets no title')
    const nm = d.querySelector('#graphRepoPick span')
    widths(nm, 200, 60)
    hover(nm)
    check(tipOf(nm) === 'demo' && tipOf(d.getElementById('graphRepoPick')) === 'Switch repository', 'the cut repo name of the select gets its full name; the select keeps its own title')
  }
  t.w.close()
}

// ---- GitLanes: the All branches and Current branch switch shows its mode and count (D29) ----
{
  // As in tint: the commits of Current branch are the first rows of All branches; the others come after them.
  const hx = (i) => i.toString(16).padStart(40, '0')
  const cm = (i) => ({ hash: hx(i + 1), short: hx(i + 1).slice(-7), author: 'Ada', date: '1 hour ago', refs: i === 0 ? ['HEAD -> main'] : [], parents: [hx(i + 2)], subject: 'Commit ' + i })
  const ALL = Array.from({ length: 130 }, (_, i) => cm(i))
  const CUR = ALL.slice(0, 3)
  const gate = { hold: null }
  const scopeTab = (lang) => mount({
    lang, store: { graphRefLayout: 'column' },
    extra: {
      'scm.activeRepo': () => ({ workspaceId: 'w1', active: '', id: 'w1', repos: [{ id: 'w1', path: '', name: 'demo', isRoot: true }], truncated: false }),
      'scm.log': async (i) => {
        // A held reply of All branches comes only when the test lets it go.
        if (i.all && gate.hold) await gate.hold
        const src = i.all ? ALL : CUR
        const commits = src.slice(i.skip || 0, (i.skip || 0) + i.limit)
        return { commits, graph: commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 })) }
      }
    }
  })
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
  let t = scopeTab()
  const d = t.d
  const logs = () => t.calls.filter(([c]) => c === 'scm.log')
  // D32: the label of the branches menu names the scope.
  const on = () => ({ 'All branches': '1', 'Current branch': '0' })[d.querySelector('.g-branch-label')?.textContent] || ''
  const head = () => d.querySelector('.graph-list .g-count')?.textContent
  const rows = () => d.querySelectorAll('.g-row').length
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })); await settle()
  check(logs().at(-1)?.[1].all === true && rows() === 120 && on() === '1', 'the tab opens on All branches with 120 rows: ' + rows() + ' ' + on())
  check(head() === 'All branches · 120+ commits', 'the list header says All branches and 120+ commits while more can load: ' + head())
  check(d.querySelector('.graph-list')?.firstElementChild?.classList.contains('g-count') && d.querySelector('.g-count + .g-head'), 'the header line is the first line of the list, over the header row of the Column layout')

  // A click on Current branch sends all: false and shows its reply.
  let n = logs().length
  await t.menu('[data-act="graphScope"][data-all="0"]'); await settle()
  check(logs().length === n + 1 && logs().at(-1)[1].all === false && logs().at(-1)[1].skip === 0, 'a click on Current branch sends scm.log with all: false from the top')
  check(rows() === 3 && d.querySelector('.g-row')?.dataset.hash === CUR[0].hash && on() === '0', 'Current branch shows its 3 commits and the branches menu says Current branch: ' + rows() + ' ' + on())
  check(head() === 'Current branch · 3 commits', 'the list header says Current branch and 3 commits: ' + head())

  // A click on All branches sends all: true and shows its reply again.
  n = logs().length
  await t.menu('[data-act="graphScope"][data-all="1"]'); await settle()
  check(logs().length === n + 1 && logs().at(-1)[1].all === true, 'a click on All branches sends scm.log with all: true')
  check(rows() === 120 && on() === '1' && head() === 'All branches · 120+ commits', 'All branches shows its 120 rows again, highlighted, with its header: ' + rows() + ' ' + head())

  // D32: the branches menu has a check mark on the active scope; the other item has none.
  await t.click('#graphBranchBtn'); await settle()
  const items = [...d.querySelectorAll('#graphBranchMenu [data-act="graphScope"]')]
  check(items.map((b) => b.dataset.all + ':' + b.getAttribute('aria-checked') + ':' + b.querySelector('.ck').textContent).join() === '1:true:✓,0:false:', 'the branches menu marks All branches with a check: ' + items.map((b) => b.getAttribute('aria-checked')).join())
  d.activeElement.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle()

  // A slow reply of an older load does not replace the newer list.
  await t.menu('[data-act="graphScope"][data-all="0"]'); await settle()
  let release
  gate.hold = new Promise((r) => { release = r })
  await t.menu('[data-act="graphScope"][data-all="1"]'); await settle()
  check(on() === '1' && rows() === 3 && head() === 'Current branch · 3 commits', 'while the reply of All branches is on its way, the button follows the click and the header still names the list on screen: ' + head())
  await t.menu('[data-act="graphScope"][data-all="0"]'); await settle()
  release(); gate.hold = null; await settle()
  check(rows() === 3 && on() === '0' && head() === 'Current branch · 3 commits' && !d.querySelector('.g-loading'), 'the late reply of the older All branches load does not replace the newer Current branch list: ' + rows() + ' ' + head())
  t.w.close()

  // The header in Chinese, and in the With message layout.
  t = scopeTab('zh-CN')
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: false })); await settle()
  check(t.d.querySelector('.g-count')?.textContent === '当前分支 · 3 个提交', 'the header in Chinese: ' + t.d.querySelector('.g-count')?.textContent)
  t.w.close()
  t = mount({
    store: { graphRefLayout: 'message' },
    extra: {
      'scm.activeRepo': () => ({ workspaceId: 'w1', active: '', id: 'w1', repos: [{ id: 'w1', path: '', name: 'demo', isRoot: true }], truncated: false }),
      'scm.log': (i) => { const commits = CUR.slice(0, 1); return { commits, graph: [{ lane: 0, color: 0, top: [], bottom: [], width: 1 }] } }
    }
  })
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: false })); await settle()
  check(t.d.querySelector('.g-count')?.textContent === 'Current branch · 1 commit' && t.d.querySelector('.g-count + .g-head .g-hgrouped'), 'the With message layout has the header line too, with 1 commit: ' + t.d.querySelector('.g-count')?.textContent)
  t.w.close()
}

// ---- GitLanes: the Refs filter shows its pick (task 16) and lists unmerged refs first (D30) ----
{
  const hx = (i) => i.toString(16).padStart(40, '0')
  const cm = (i, ref) => ({ hash: hx(i + 1), short: hx(i + 1).slice(-7), author: 'Ada', date: '1 hour ago', refs: ref ? [ref] : [], parents: [hx(i + 2)], subject: 'Commit ' + i })
  const ALL = Array.from({ length: 130 }, (_, i) => cm(i, i === 0 ? 'HEAD -> main' : ''))
  // The commits of one ref: a branch the current branch does not hold has commits of its own.
  const OF = { 'v0.1.x/topic': [cm(500, 'v0.1.x/topic'), cm(501), ...ALL.slice(40, 52)], 'old-fix': ALL.slice(5, 60), 'origin/side': [cm(600, 'origin/side')] }
  // As in tint: scm.branches lists newest first, so merged branches come before the current one.
  const BRANCHES = [{ name: 'no-flash', current: false }, { name: 'main', current: true }, { name: 'v0.1.x/topic', current: false }, { name: 'old-fix', current: false }, { name: 'wip', current: false }]
  const refTab = (merged = true) => mount({
    store: { graphRefLayout: 'column' },
    extra: {
      'scm.activeRepo': () => ({ workspaceId: 'w1', active: '', id: 'w1', repos: [{ id: 'w1', path: '', name: 'demo', isRoot: true }], truncated: false }),
      'scm.branches': () => ({ branches: BRANCHES }),
      'scm.refs': () => ({
        remotes: ['origin'], remoteBranches: ['origin/side', 'origin/main'], tags: ['v1.0.0'],
        ...(merged ? { merged: { branches: ['no-flash', 'main', 'old-fix'], remoteBranches: ['origin/main'] } } : {})
      }),
      'scm.log': (i) => {
        const src = i.refs ? [...new Map(i.refs.flatMap((r) => OF[r] || []).map((c) => [c.hash, c])).values()] : ALL
        const commits = src.slice(i.skip || 0, (i.skip || 0) + i.limit)
        return { commits, graph: commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 })) }
      }
    }
  })
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
  let t = refTab()
  const d = t.d
  const logs = () => t.calls.filter(([c]) => c === 'scm.log')
  const head = () => d.querySelector('.graph-list .g-count')?.textContent
  const shown = () => [...d.querySelectorAll('.g-row')].map((r) => r.dataset.hash)
  const pop = () => d.getElementById('graphRefPop')
  // D32: the Refs list opens from the branches menu, under its button.
  const btn = () => d.getElementById('graphBranchBtn')
  const label = () => d.querySelector('.g-branch-label')?.textContent
  const list = () => [...pop().children].filter((x) => x.matches('.rp-sec, label')).map((x) => x.matches('.rp-sec') ? '#' + x.textContent : x.textContent + (x.classList.contains('rp-merged') ? '~' : ''))
  const pick = async (name, on = true) => {
    const cb = pop()?.querySelector(`input[data-graph-ref="${name}"]`)
    if (!cb) { errors.push('missing ref ' + name); return }
    cb.focus(); cb.checked = on; cb.dispatchEvent(new t.w.Event('change', { bubbles: true })); await settle()
  }
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })); await settle()
  check(head() === 'All branches · 120+ commits' && btn()?.getAttribute('aria-expanded') === 'false', 'the refs tab opens on All branches: ' + head())

  // D30: the current branch at the top, then the unmerged refs, then the dimmed merged group, then the tags.
  await t.menu('[data-act="graphRefToggle"]'); await settle()
  check(pop() && btn().getAttribute('aria-expanded') === 'true', 'a click on Refs opens the Refs list')
  check(list().join('|') === '#Local Branches|main|v0.1.x/topic|wip|#Remote Branches|origin/side|#Merged into main|no-flash~|old-fix~|origin/main~|#Tags|v1.0.0',
    'the Refs list shows the current branch, then the unmerged refs, then a dimmed Merged into main group, then the tags: ' + list().join('|'))
  const rule = [...d.styleSheets].flatMap((s) => [...s.cssRules]).find((r) => r.selectorText === '.ref-pop label.rp-merged')
  check(rule && Number(rule.style.opacity) < 1, 'a merged ref row is dimmed: ' + (rule && rule.cssText))

  // A pick sends scm.log with that ref, shows only its commits, names the filter, and the list keeps the pick in place.
  // Rows of 25 px, under a 40 px "Clear filter" line while refs are picked (jsdom has no layout).
  Object.defineProperty(t.w.HTMLLabelElement.prototype, 'offsetTop', { configurable: true, get() {
    const p = this.closest('#graphRefPop')
    return p ? [...p.querySelectorAll('label')].indexOf(this) * 25 + (p.querySelector('[data-act="graphClearRefs"]') ? 40 : 0) : 0
  } })
  pop().scrollTop = 120
  let n = logs().length
  await pick('v0.1.x/topic')
  check(logs().length === n + 1 && JSON.stringify(logs().at(-1)[1].refs) === '["v0.1.x/topic"]' && logs().at(-1)[1].all === false && logs().at(-1)[1].skip === 0,
    'a pick of v0.1.x/topic sends scm.log with refs ["v0.1.x/topic"] from the top: ' + JSON.stringify(logs().at(-1)?.[1]))
  check(shown().join() === OF['v0.1.x/topic'].map((c) => c.hash).join() && head() === '1 ref · 14 commits', 'the list shows the 14 commits of the picked ref and its header says 1 ref · 14 commits: ' + head())
  check(label() === '1 ref' && btn().classList.contains('on') && btn().title === 'Branches to show: 1 ref', 'the branches menu says 1 ref ▾ and is highlighted: ' + label())
  check(pop() && pop().scrollTop === 160 && d.activeElement?.dataset?.graphRef === 'v0.1.x/topic' && pop().querySelector('input[data-graph-ref="v0.1.x/topic"]').checked,
    'the Refs list stays open with the pick checked, focused and at the same place on screen: the Clear filter line above it moves the scroll by its 40 px: ' + pop()?.scrollTop)

  // A merged ref can still be picked: two refs, their commits, the header names both.
  await pick('old-fix')
  check(JSON.stringify(logs().at(-1)[1].refs) === '["v0.1.x/topic","old-fix"]' && head() === '2 refs · 57 commits' && label() === '2 refs' && pop().scrollTop === 160,
    'a pick of the merged old-fix adds it: 2 refs · 57 commits, Refs (2): ' + head())

  // Escape closes the list and keeps the filter; the focus goes back to the Refs button.
  d.activeElement.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle()
  check(!pop() && btn().getAttribute('aria-expanded') === 'false' && d.activeElement === btn() && head() === '2 refs · 57 commits', 'Escape closes the Refs list, keeps the filter and focuses the branches menu button')

  // A click outside closes the list; a click inside does not.
  await t.menu('[data-act="graphRefToggle"]'); await settle()
  pop().querySelector('label').dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true }))
  check(!!pop(), 'a mousedown inside the Refs list keeps it open')
  d.querySelector('.graph-pane').dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true })); await settle()
  check(!pop() && btn().getAttribute('aria-expanded') === 'false', 'a mousedown on the list of commits closes the Refs list')

  // Clear filter goes back to the scope.
  await t.menu('[data-act="graphRefToggle"]'); await settle()
  n = logs().length
  await t.click('[data-act="graphClearRefs"]'); await settle()
  check(logs().length === n + 1 && !logs().at(-1)[1].refs && logs().at(-1)[1].all === true && shown().length === 120 && head() === 'All branches · 120+ commits' && label() === 'All branches' && !btn().classList.contains('on'),
    'Clear filter goes back to All branches: ' + head())
  t.w.close()

  // An older worker that sends no merged field: one group, as before.
  t = refTab(false)
  await t.open(JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })); await settle()
  await t.menu('[data-act="graphRefToggle"]'); await settle()
  const plain = [...t.d.getElementById('graphRefPop').querySelectorAll('.rp-sec, label')].map((x) => x.textContent).join('|')
  check(plain === 'Local Branches|main|no-flash|v0.1.x/topic|old-fix|wip|Remote Branches|origin/side|origin/main|Tags|v1.0.0' && !t.d.querySelector('.rp-merged'),
    'with no merged field the Refs list has no merged group: ' + plain)
  t.w.close()
}

// ---- GitLanes: the short top bar, the branches menu, the Settings menu and the header row layout button (task 17, D32) ----
{
  const H2 = 'b'.repeat(40)
  const commits = [
    { hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: ['HEAD -> main', 'topic'], refKinds: ['head', 'local'], parents: [H2], subject: 'Fix price' },
    { hash: H2, short: 'bbbbbbb', author: 'Bob', date: '2 hours ago', refs: [], refKinds: [], parents: [], subject: 'Add cart' }
  ]
  const graph = commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 }))
  const barTab = (lang = 'auto', store = {}) => mount({
    files: [{ path: 'src/a.ts', status: 'M', added: 2, removed: 1 }], lang, store,
    extra: {
      'scm.activeRepo': () => ({ workspaceId: 'w1', active: '', id: 'w1', repos: [{ id: 'w1', path: '', name: 'demo', isRoot: true }], truncated: false }),
      'scm.log': () => ({ commits, graph }),
      'scm.branches': () => ({ branches: [{ name: 'main', current: true }, { name: 'topic', current: false }] }),
      'scm.refs': () => ({ remotes: [], remoteBranches: [], tags: [] }),
      'scm.commitInfo': (i) => { const c = commits.find((x) => x.hash === i.hash); return { ...c, email: 'a@x.io', timestamp: 1700000000, message: c.subject } }
    }
  })
  const settle = async () => { for (let i = 0; i < 4; i++) await tick() }
  const stubText = JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })
  const logs = (t) => t.calls.filter(([n]) => n === 'scm.log')
  const sets = (t, name, k) => t.calls.filter(([n, key]) => n === name && key === k).map(([, , v]) => v)
  let t = barTab()
  await t.open(stubText); await settle()
  const d = t.d
  const bar = () => d.querySelector('.atlas-bar.g-bar')
  const label = () => d.querySelector('.g-branch-label')?.textContent
  const menuItems = (id) => [...(d.getElementById(id)?.querySelectorAll('.g-msec, .g-mi') || [])].map((x) => x.classList.contains('g-msec') ? '#' + x.textContent : (x.getAttribute('aria-checked') === 'true' ? '✓' : '') + x.textContent.replace('✓', ''))
  const escape = async () => { d.activeElement.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle() }

  // The top bar: the repo, the search, the branches menu, Refresh and Settings, and none of the old text buttons.
  const parts = [...bar().children].map((c) => c.matches('.g-repo') ? 'repo' : c.id === 'graphQuery' ? 'search' : c.querySelector('#graphBranchBtn') ? 'branches' : c.matches('[data-act="graphRefresh"]') ? 'refresh' : c.querySelector('#graphSettingsBtn') ? 'settings' : c.className)
  check(parts.join() === 'repo,search,branches,refresh,settings', 'the top bar has the repo, the search, the branches menu, Refresh and Settings in this order: ' + parts.join())
  const texts = [...bar().querySelectorAll('button')].map((b) => b.textContent.trim())
  check(!texts.some((x) => /^(All branches|Current branch|Refs|Column|With message|Refresh|Split|Inline)( \(\d+\))?$/.test(x) && x !== label()) && !bar().querySelector('[data-mode], .seg, [data-act="graphScope"], [data-act="graphRefLayout"]') && !bar().querySelector('.path-title'),
    'the old text buttons All branches, Current branch, Refs, Column, With message, Refresh, Split and Inline are gone from the top bar: ' + texts.join('|'))
  const ibtns = [...bar().querySelectorAll('.g-ibtn')]
  check(ibtns.map((b) => b.querySelector('svg')?.dataset.icon + ':' + b.title + ':' + b.getAttribute('aria-label')).join() === 'refresh:Refresh:Refresh,settings-gear:Settings:Settings',
    'Refresh and Settings are the codicons refresh and settings-gear, each with a hover title and an aria-label: ' + ibtns.map((b) => b.title).join())
  const bb = d.getElementById('graphBranchBtn')
  check(bb.querySelector('svg.g-ci')?.dataset.icon === 'filter' && bb.querySelector('svg.chev') && label() === 'All branches' && bb.title === 'Branches to show: All branches' && bb.getAttribute('aria-label') === bb.title && bb.getAttribute('aria-expanded') === 'false',
    'the branches menu button has the codicon filter, the label All branches ▾ and a hover title: ' + bb.title)
  check(/\.atlas-bar\.g-bar input\.search \{ flex: 1 1 0;/.test(d.querySelector('style').textContent) && !d.getElementById('graphQuery').getAttribute('style'), 'the search box takes the free width of the bar and shrinks first')
  let n = logs(t).length
  await t.click('[data-act="graphRefresh"]'); await settle()
  check(logs(t).length === n + 1, 'the Refresh icon loads the list again')

  // The branches menu: All branches, Current branch, and Choose branches and tags…, which opens the Refs list.
  await t.click('#graphBranchBtn'); await settle()
  check(menuItems('graphBranchMenu').join('|') === '✓All branches|Current branch|Choose branches and tags…' && d.getElementById('graphBranchBtn').getAttribute('aria-expanded') === 'true' &&
    d.getElementById('graphBranchMenu').getAttribute('role') === 'menu' && d.activeElement?.dataset.all === '1',
    'a click opens the branches menu with a check on All branches and the focus on it: ' + menuItems('graphBranchMenu').join('|'))
  d.activeElement.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await tick()
  check(d.activeElement?.dataset.all === '0', 'ArrowDown moves to Current branch')
  await escape()
  check(!d.getElementById('graphBranchMenu') && d.activeElement === d.getElementById('graphBranchBtn') && d.getElementById('graphBranchBtn').getAttribute('aria-expanded') === 'false', 'Escape closes the menu and focuses its button')
  n = logs(t).length
  await t.menu('[data-act="graphScope"][data-all="0"]'); await settle()
  check(logs(t).length === n + 1 && logs(t).at(-1)[1].all === false && label() === 'Current branch' && !d.getElementById('graphBranchMenu') && d.querySelector('.g-count-mode')?.textContent === 'Current branch',
    'Current branch in the menu loads the current branch, closes the menu, and the label and the list header follow: ' + label())
  await t.click('#graphBranchBtn'); await settle()
  check(menuItems('graphBranchMenu').join('|') === 'All branches|✓Current branch|Choose branches and tags…', 'the check mark follows the scope')
  d.querySelector('.graph-pane').dispatchEvent(new t.w.MouseEvent('mousedown', { bubbles: true })); await settle()
  check(!d.getElementById('graphBranchMenu'), 'a mousedown outside closes the branches menu')
  await t.menu('[data-act="graphRefToggle"]'); await settle()
  const pop = d.getElementById('graphRefPop')
  check(pop && !d.getElementById('graphBranchMenu') && pop.closest('.g-menu-wrap')?.querySelector('#graphBranchBtn') && d.getElementById('graphBranchBtn').getAttribute('aria-expanded') === 'true',
    'Choose branches and tags… opens the Refs list under the branches menu button')
  const box = pop?.querySelector('input[data-graph-ref="topic"]')
  if (box) { box.checked = true; box.dispatchEvent(new t.w.Event('change', { bubbles: true })); await settle() }
  check(JSON.stringify(logs(t).at(-1)[1].refs) === '["topic"]' && label() === '1 ref' && d.getElementById('graphBranchBtn').classList.contains('on') && d.querySelector('.g-count-mode')?.textContent === '1 ref',
    'a picked ref filters the list and the label says 1 ref ▾: ' + label())
  await t.click('#graphBranchBtn'); await settle()
  check(!d.getElementById('graphRefPop') && !d.getElementById('graphBranchMenu'), 'a click on the button closes the open Refs list')
  await t.click('#graphBranchBtn'); await settle()
  check(menuItems('graphBranchMenu').join('|') === 'All branches|Current branch|✓Choose branches and tags…', 'with refs picked the check is on Choose branches and tags…')
  await t.click('[data-act="graphScope"][data-all="1"]'); await settle()
  check(label() === 'All branches' && !logs(t).at(-1)[1].refs && logs(t).at(-1)[1].all === true, 'All branches clears the refs and loads every branch')

  // The header row, in both layouts; its combine button switches them, and its title follows.
  const group = () => d.querySelector('.g-head .g-group')
  check([...d.querySelectorAll('.g-head .g-hc')].map((c) => c.textContent).join('|') === 'Graph|Branches / Tags|Message' && group()?.closest('.g-hrefs') &&
    group().nextElementSibling?.classList.contains('g-resize') && group().querySelector('svg')?.dataset.icon === 'combine' &&
    group().title === 'Group Branches / Tags with Message' && group().getAttribute('aria-label') === group().title && group().getAttribute('aria-pressed') === 'false',
    'the Column layout: the header row Graph, Branches / Tags, Message, with the combine button at the right edge of Branches / Tags: ' + group()?.title)
  d.querySelector('.graph-pane').scrollTop = 28
  n = logs(t).length
  await t.click('.g-head .g-group'); await settle()
  const hc = [...d.querySelectorAll('.g-head > *')]
  check(hc.map((c) => c.classList.contains('g-hgraph') ? 'graph' : c.textContent).join('|') === 'graph|Branches / Tags + Message' && hc[1].firstElementChild === group() &&
    group().title === 'Ungroup Branches / Tags from Message' && group().getAttribute('aria-label') === group().title && group().getAttribute('aria-pressed') === 'true' &&
    !d.querySelector('.g-cell-refs') && d.querySelector('.g-row .g-badges') && sets(t, 'storage.set', 'graphRefLayout').join() === 'message' && logs(t).length === n,
    'a click groups the names with the message: the header reads Graph, then the highlighted button and Branches / Tags + Message, and the choice is stored: ' + group()?.title)
  check(/\.g-group\[aria-pressed="true"\] \{ background:/.test(d.querySelector('style').textContent), 'the button is highlighted while grouped')
  await t.click('.g-head .g-group'); await settle()
  check(d.querySelector('.g-hrefs .g-group')?.getAttribute('aria-pressed') === 'false' && d.querySelector('.g-cell-refs') && sets(t, 'storage.set', 'graphRefLayout').join() === 'message,column',
    'a second click puts the names back in their own column')

  // The Settings menu: the layout, the diff and the language, with a check mark on each current choice.
  await t.click('#graphSettingsBtn'); await settle()
  check(menuItems('graphSettingsMenu').join('|') === '#Branches / Tags|✓In their own column|Grouped with the message|#Diff|✓Split|Inline|#Language|✓Auto (follow Orca)|English|简体中文' &&
    d.getElementById('graphSettingsBtn').getAttribute('aria-expanded') === 'true',
    'the Settings menu lists the layout, the diff and the language with checks: ' + menuItems('graphSettingsMenu').join('|'))
  await t.click('[data-act="graphRefLayout"][data-layout="message"]'); await settle()
  check(!d.getElementById('graphSettingsMenu') && d.querySelector('.g-hgrouped') && sets(t, 'storage.set', 'graphRefLayout').at(-1) === 'message', 'Grouped with the message switches the layout and closes the menu')
  await t.menu('[data-act="graphRefLayout"][data-layout="column"]'); await settle()
  check(d.querySelector('.g-hrefs') && sets(t, 'storage.set', 'graphRefLayout').at(-1) === 'column', 'In their own column switches it back')
  await t.menu('[data-act="graphDiffMode"][data-diff="inline"]'); await settle()
  check(sets(t, 'storage.set', 'diffMode').join() === 'inline', 'Inline in the Settings menu stores diffMode inline')
  await t.click('#graphSettingsBtn'); await settle()
  check(menuItems('graphSettingsMenu').slice(3, 6).join('|') === '#Diff|Split|✓Inline', 'the check mark follows the diff mode')
  await escape()

  // Split / Inline are in the header of the file diff of the details pane.
  await t.click('.g-row'); await settle()
  const diffHead = () => d.querySelector('.gi-diff .card-h')
  check(diffHead()?.querySelector('.hash')?.textContent === 'src/a.ts' && [...diffHead().querySelectorAll('.seg button')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join('|') === 'Split|Inline*',
    'the header of the file diff has Split / Inline with Inline on: ' + diffHead()?.textContent)
  await t.click('.gi-diff .card-h [data-mode="split"]'); await settle()
  check(sets(t, 'storage.set', 'diffMode').join() === 'inline,split' && diffHead()?.querySelector('[data-mode="split"]')?.classList.contains('on'), 'Split in the file diff header stores diffMode split')

  // Language: the plugin setting uiLanguage, written with orca.settings as Orca's Settings page writes it.
  await t.menu('[data-act="graphLang"][data-lang="zh-CN"]'); await settle()
  check(sets(t, 'settings.set', 'uiLanguage').join() === 'zh-CN' && label() === '全部分支' && d.getElementById('graphSettingsBtn').title === '设置' && d.querySelector('[data-act="graphRefresh"]').title === '刷新' &&
    d.getElementById('graphBranchBtn').title === '显示的分支: 全部分支' && group()?.title === '将分支 / 标签与消息合并显示',
    '简体中文 writes uiLanguage zh-CN and the tab turns Chinese: ' + label() + ' / ' + d.getElementById('graphSettingsBtn').title)
  await t.click('#graphSettingsBtn'); await settle()
  check(menuItems('graphSettingsMenu').join('|') === '#分支 / 标签|✓单独一栏|与消息合并|#差异|✓双栏|内联|#语言|自动（跟随 Orca）|English|✓简体中文', 'the Settings menu in Chinese, with the check on 简体中文: ' + menuItems('graphSettingsMenu').join('|'))
  await t.click('#graphBranchBtn'); await settle()
  check(!d.getElementById('graphSettingsMenu') && menuItems('graphBranchMenu').join('|') === '✓全部分支|当前分支|选择分支和标签…', 'opening the branches menu closes the Settings menu; the branches menu in Chinese')
  await t.menu('[data-act="graphLang"][data-lang="auto"]'); await settle()
  check(sets(t, 'settings.set', 'uiLanguage').join() === 'zh-CN,auto' && label() === 'All branches', 'Auto writes uiLanguage auto and the tab follows Orca (English here)')
  t.w.close()

  // A tab that opens in the grouped layout shows the header row too.
  t = barTab('en', { graphRefLayout: 'message' })
  await t.open(stubText); await settle()
  check(t.d.querySelector('.g-head .g-hgrouped')?.textContent === 'Branches / Tags + Message' && t.d.querySelector('.g-group')?.getAttribute('aria-pressed') === 'true', 'a tab that opens grouped shows the grouped header row')
  await t.click('#graphSettingsBtn'); await settle()
  check(t.d.querySelector('#graphSettingsMenu [data-lang="en"]')?.getAttribute('aria-checked') === 'true' && t.d.querySelector('#graphSettingsMenu [data-layout="message"]')?.getAttribute('aria-checked') === 'true',
    'with uiLanguage en the Settings menu checks English and the grouped layout')
  t.w.close()
}

// ---- GitLanes: the graph says Loading… until the first answer of the worker ----
{
  const EMPTY = 'No commits match this query.'
  const held = (repos, commits) => {
    let answer
    const gate = new Promise((r) => { answer = r })
    const t = mount({
      extra: {
        'scm.activeRepo': async () => { await tick(); return { workspaceId: 'w1', active: '', id: 'w1', repos, truncated: false } },
        'scm.log': async () => { await gate; return { commits, graph: commits.map(() => ({ lane: 0, color: 0, top: [], bottom: [], width: 1 })) } }
      }
    })
    // Every note the page draws, also one that the next render replaces at once.
    const notes = []
    new t.w.MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.querySelectorAll) notes.push(...[...n.querySelectorAll('.graph-list .note')].map((x) => x.textContent)) })
      .observe(t.d.getElementById('app'), { childList: true })
    return Object.assign(t, { notes, answer: async () => { answer(); await tick(); await tick() } })
  }
  const ONE = [{ id: 'w1', path: '', name: 'demo', isRoot: true }]
  const stubText = JSON.stringify({ v: 1, workspaceId: 'w1', kind: 'graph', all: true })
  const note = (t) => t.d.querySelector('.note')?.textContent

  let t = held(ONE, [{ hash: HASH, short: 'aaaaaaa', author: 'Ada', date: '1 hour ago', refs: [], parents: [], subject: 'First' }])
  await t.open(stubText); await tick()
  check(t.calls.some(([c]) => c === 'scm.log') && note(t) === 'Loading…', 'with scm.log held back the graph shows Loading…: ' + note(t))
  await t.answer()
  check(t.d.querySelectorAll('.g-row').length === 1 && t.notes.length > 1 && t.notes.every((x) => x === 'Loading…'), 'before the first commits the graph shows only Loading…: ' + t.notes.join('|'))
  t.w.close()

  t = held(ONE, [])
  await t.open(stubText); await tick()
  check(!t.notes.includes(EMPTY), 'a repo with no commits shows no empty note before the answer: ' + t.notes.join('|'))
  await t.answer()
  check(note(t) === EMPTY, 'an answer with no commits shows the empty note: ' + note(t))
  t.w.close()

  t = held([], [])
  await t.open(stubText); await tick()
  check(note(t) === 'No Git repository in this folder.' && !t.notes.includes(EMPTY), 'a folder with no repo shows its own note: ' + note(t) + ' / ' + t.notes.join('|'))
  t.w.close()
}

console.log(errors.length ? errors.join('\n') : 'editor smoke OK')
process.exit(errors.length ? 1 : 0)
