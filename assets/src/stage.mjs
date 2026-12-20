// What window.html and cover.html share: the --orca-* values of Orca's dark and light themes, the colors of the window
// drawn around the pages, the made-up worker, and the steps that load the two real pages and drive them.
//
// A page that imports this file must load bridge.js first (it defines `GitLanesDemo.createWorker`), and every frame it
// loads with `loadPage` must be its own child, since bridge.js in a frame reads `window.parent.GitLanesDemo`.

/** The --orca-* variables Orca sets on a plugin page (Orca's own tokens). */
export const ORCA = {
  dark: {
    background: '#0a0a0a', foreground: '#f0f0f0', card: '#171717', 'card-foreground': '#f0f0f0', popover: '#171717', 'popover-foreground': '#f0f0f0',
    primary: '#e5e5e5', 'primary-foreground': '#171717', secondary: '#262626', 'secondary-foreground': '#f0f0f0', muted: '#262626',
    'muted-foreground': '#acacac', accent: '#404040', 'accent-foreground': '#f0f0f0', destructive: '#f87171', border: '#272727', input: '#3a3a3a',
    ring: '#737373', 'editor-surface': '#1e1e1e', 'floating-border': '#383838', 'menu-separator': '#2f2f2f', radius: '0.625rem'
  },
  light: {
    background: '#ffffff', foreground: '#0a0a0a', card: '#ffffff', 'card-foreground': '#0a0a0a', popover: '#ffffff', 'popover-foreground': '#0a0a0a',
    primary: '#171717', 'primary-foreground': '#fafafa', secondary: '#f5f5f5', 'secondary-foreground': '#171717', muted: '#f5f5f5',
    'muted-foreground': '#696969', accent: '#f5f5f5', 'accent-foreground': '#171717', destructive: '#dc2626', border: '#e5e5e5', input: '#e5e5e5',
    ring: '#a1a1a1', 'editor-surface': '#ffffff', 'floating-border': '#dbdbdb', 'menu-separator': '#ededed', radius: '0.625rem'
  }
}
const FONTS = '--orca-font-sans:-apple-system,"SF Pro Text","Helvetica Neue",Arial,sans-serif;--orca-font-mono:"SF Mono",Menlo,monospace;'

/** The colors of the drawn Orca window around the pages, as CSS variables (`--canvas`, `--left`, ...). */
export const CHROME = {
  dark: { canvas: '#111111', left: '#1c1c1c', right: '#0a0a0a', editor: '#0a0a0a', fg: '#f0f0f0', 'muted-fg': '#acacac', strip: '#262626',
    'tab-active': '#2a2a2a', field: '#262626', 'card-on': '#2c2c2c', 'card-border': '#3a3a3a' },
  light: { canvas: '#f5f5f5', left: '#f5f5f5', right: '#ffffff', editor: '#ffffff', fg: '#0a0a0a', 'muted-fg': '#696969', strip: '#e5e5e5',
    'tab-active': '#e6e6e6', field: '#ebebeb', 'card-on': '#ffffff', 'card-border': '#e0e0e0' }
}

/** The lane colors of the Commit Graph (GRAPH_COLORS of editor/atlas-view.html), for the glows of the backgrounds. */
export const LANES = ['#4fc1ff', '#c678dd', '#e5c07b', '#98c379', '#e06c75', '#56b6c2', '#d19a66', '#61afef']

/** The icons of the drawn window (stroked, 24 x 24). */
export const ICON = {
  term: '<svg viewBox="0 0 24 24"><path d="M4 17l6-6-6-6M12 19h8"/></svg>',
  branch: '<svg viewBox="0 0 24 24"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>',
  files: '<svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
}

/** Sets the window colors of `theme` on the root element of this page. */
export function setChrome(theme) {
  for (const [k, v] of Object.entries(CHROME[theme])) document.documentElement.style.setProperty('--' + k, v)
}

/**
 * Starts the made-up worker with the active repo `active` and the stored values `store`. The panel keeps a snapshot in
 * localStorage; each render starts without one.
 */
export function startWorker(D, active, store) {
  try { localStorage.clear() } catch (e) { /* no storage: nothing to clear */ }
  return (GitLanesDemo.worker = GitLanesDemo.createWorker(D, {
    active,
    store: { ...store, ['active:' + D.WORKSPACE.id]: active, avatarPhotos: 'no' }
  }))
}

/** Loads a page of the plugin into `frame`, unchanged, with bridge.js and the --orca-* variables ahead of its own script. */
export async function loadPage(frame, url, role, theme) {
  const html = await (await fetch(url)).text()
  const vars = Object.entries(ORCA[theme]).map(([k, v]) => `--orca-${k}:${v};`).join('') + FONTS
  const head = `<style>:root{${vars}}</style><script src="${new URL('bridge.js', import.meta.url)}" data-role="${role}"><\/script>`
  frame.srcdoc = html.replace(/<head>/i, '<head>' + head)
  await new Promise((done) => frame.addEventListener('load', done, { once: true }))
}
/** The two pages, from this folder. */
export const EDITOR_URL = new URL('../../editor/atlas-view.html', import.meta.url).href
export const PANEL_URL = new URL('../../panel/index.html', import.meta.url).href

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
/** Waits until `test` gives a truthy value, up to 15 s. */
export async function until(test, what) {
  for (let i = 0; i < 300; i++) {
    const v = test()
    if (v) return v
    await sleep(50)
  }
  throw new Error('timed out: ' + what)
}
/** A click on `sel` (a selector or an element) inside the document `doc`, as the page's own listeners see it. */
export function click(doc, sel) {
  const el = typeof sel === 'string' ? doc.querySelector(sel) : sel
  if (!el) throw new Error('missing: ' + sel)
  el.dispatchEvent(new (doc.defaultView.MouseEvent)('click', { bubbles: true }))
}

/**
 * The steps on the two pages: `editor` and `panel` are their frames (either may be null when a picture shows one page).
 * `D` is the demo data, for the commit the screenshots select.
 */
export function driver(D, editor, panel) {
  const ed = () => editor.contentDocument
  const pa = () => panel.contentDocument
  const graphRows = () => ed().querySelectorAll('.graph-pane .g-row').length
  const graphIdle = () => !ed().querySelector('.graph-pane .note, .graph-pane .g-loading')
  return {
    ed, pa, graphRows, graphIdle,
    pane: () => ed().querySelector('.graph-pane'),
    /** The graph of `name` is drawn, with the worktree marks of its chips. */
    async graphReady(name) {
      await until(() => graphRows() > 0 && graphIdle() && ed().querySelector('#graphRepoPick span')?.textContent === name, 'graph of ' + name)
    },
    async panelReady(name) {
      await until(() => pa().querySelector('#repoPick span')?.textContent === name && pa().querySelector('#changes .row'), 'panel of ' + name)
    },
    /** Closes the commit details pane; a tab opens with it closed (D27). */
    async closeDetails() {
      if (ed().querySelector('.graph-split.details-closed')) return
      click(ed(), '[data-act="graphCloseDetails"]')
      await until(() => ed().querySelector('.graph-split.details-closed'), 'details closed')
    },
    /** Selects the featured commit of web: the details pane opens on its first file and its diff. */
    async selectFeatured() {
      click(ed(), `.g-row[data-hash="${D.history('web').featured}"]`)
      await until(() => ed().querySelector('.graph-inspector .gi-diff table'), 'commit details')
    },
    /** Opens the repo select of the panel's Repositories row, with its worktree rows. */
    async openPanelRepos() {
      click(pa(), '#repoPick')
      await until(() => pa().querySelector('#menu .repo-opt.wt-opt'), 'repo list')
    },
    /** Opens the repo select of the Commit Graph tab, with its worktree rows. */
    async openGraphRepos() {
      await until(() => ed().querySelector('#graphRepoPick'), 'graph repo select')
      click(ed(), '#graphRepoPick')
      await until(() => ed().querySelector('#graphRepoList .graph-repo-opt.wt-opt'), 'graph repo list')
    }
  }
}
