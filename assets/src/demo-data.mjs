// The made-up data of the store images: a workspace `acme` with the repos `/` (acme), `api`, `docs` and `web`.
// Nothing else in assets/src holds data. Every value comes from a seeded generator, so each render is the same.

/** The fixed clock of both pages: 2026-06-15T10:00:00Z. */
export const NOW = Date.UTC(2026, 5, 15, 10, 0, 0)

export const WORKSPACE = { id: 'ws-acme', folder: 'acme', worktree: 'main', path: '/work/acme' }

export const AUTHORS = [
  { name: 'Mira Chen', email: 'mira.chen@example.com' },
  { name: 'Jonas Weber', email: 'jonas.weber@example.com' },
  { name: 'Priya Nair', email: 'priya.nair@example.com' },
  { name: 'Tom Okafor', email: 'tom.okafor@example.com' }
]

/** The repos of the workspace in the order the worker's scan lists them: the folder itself first, then by path. */
export const REPOS = [
  { path: '', name: 'acme' },
  { path: 'api', name: 'api' },
  { path: 'docs', name: 'docs' },
  { path: 'web', name: 'web' }
]

// The branches and tags of web; api has its own (refsOf), so its graph looks different in the demo GIF.
export const BRANCHES = ['main', 'feat/checkout', 'fix/login-redirect', 'release/2.4']
export const REMOTE_BRANCHES = ['origin/main', 'origin/feat/checkout']
export const TAGS = ['v2.4.0-rc.1', 'v2.3.0']
const REFS = {
  web: { branches: BRANCHES, remoteBranches: REMOTE_BRANCHES, tags: TAGS },
  api: { branches: ['main', 'feat/order-cancel', 'perf/order-index'], remoteBranches: ['origin/main', 'origin/feat/order-cancel'], tags: ['v1.9.0', 'v1.8.0'] }
}
/** The local branches, the remote branches and the tags of a repo. */
export function refsOf(repoPath) {
  const repo = REPOS.find((r) => r.path === repoPath) || REPOS[0]
  return REFS[repo.name] || REFS.web
}

/**
 * The linked worktrees of each repo: `[folder name, branch, changes]`, or `[folder name, null, changes, mark]` for a
 * worktree with a detached HEAD at the commit `mark` of the history (see `marks` in `history`). Both repo selects list
 * them under their repo; the Commit Graph marks their chips (D26).
 */
const LINKED_WORKTREES = {
  web: [['web-checkout', 'feat/checkout', 3], ['web-login', 'fix/login-redirect', 0], ['web-review', null, 0, 'review']],
  api: [['api-cancel', 'feat/order-cancel', 1], ['api-bisect', null, 0, 'bisect']]
}
/** The linked worktrees of a repo: `{ name, branch, head, detached, changes, path }`; `branch` is null when detached. */
export function linkedWorktrees(repoPath) {
  const repo = REPOS.find((r) => r.path === repoPath) || REPOS[0]
  const h = history(repoPath)
  return (LINKED_WORKTREES[repo.name] || []).map(([name, branch, changes, mark]) => ({
    name, branch, changes, path: `/work/acme.worktrees/${name}`, detached: !branch,
    head: branch ? resolveRef(repoPath, branch) || h.head : h.marks[mark]
  }))
}

/* ---------- a seeded generator ---------- */
function seeded(text) {
  let h = 2166136261
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)]
const hexOf = (rnd) => Array.from({ length: 40 }, () => '0123456789abcdef'[Math.floor(rnd() * 16)]).join('')

/* ---------- commit subjects ---------- */
const SUBJECTS = {
  web: [
    'feat(cart): show the saved amount under the total', 'fix(cart): round the tax per line, not per order', 'feat(checkout): remember the last shipping address',
    'fix(login): keep the redirect target after a failed sign-in', 'feat(ui): add a compact density to the product grid', 'refactor(cart): move price math into one module',
    'fix(router): stop a double load on the back button', 'feat(i18n): add German and Dutch strings for checkout', 'chore(deps): bump vite to 5.4.2',
    'test(cart): cover coupons that expire mid-session', 'fix(a11y): give the size picker a label', 'feat(search): highlight the matched words',
    'perf(images): lazy-load product photos below the fold', 'fix(checkout): disable Pay while the card is checked', 'style(header): align the cart badge with the icon',
    'feat(account): list past orders with their status', 'fix(forms): show the error under the field it belongs to', 'refactor(api): one client for every request',
    'feat(wishlist): move an item to the cart in one click', 'fix(cart): keep the quantity when the page reloads', 'docs(web): explain the env variables',
    'feat(ui): dark mode for the order summary', 'fix(search): trim spaces before the query is sent', 'test(e2e): run the checkout flow on mobile width',
    'chore(lint): turn on no-floating-promises', 'feat(checkout): pay with a saved card', 'fix(i18n): format prices with the shop currency',
    'perf(bundle): split the admin pages out', 'fix(login): focus the email field on open', 'feat(cart): suggest items that ship together',
    'refactor(store): drop the old cart reducer', 'fix(ui): stop the toast from covering the Pay button', 'feat(product): zoom on the gallery image',
    'chore(ci): cache the Playwright browsers', 'fix(account): log out every tab at once', 'feat(reviews): sort by most helpful',
    'fix(checkout): accept postcodes with a space', 'test(login): cover the expired session path', 'feat(ui): skeleton rows while orders load',
    'fix(cart): show free shipping only above the limit'
  ],
  api: [
    'feat(orders): add a cancel endpoint', 'fix(auth): refresh tokens before they expire', 'feat(payments): retry a declined card once',
    'perf(db): index orders by customer and date', 'fix(orders): return 404 for an order of another user', 'refactor(http): one error shape for every route',
    'feat(webhooks): sign every payload', 'chore(deps): bump fastify to 4.28.1', 'test(orders): cover a cancel after shipping',
    'fix(rate-limit): count requests per key, not per IP', 'feat(catalog): filter products by stock', 'fix(payments): store the currency with the amount',
    'feat(auth): sign in with a magic link', 'perf(cache): keep product pages for 60 seconds', 'fix(db): close idle connections after 30 seconds',
    'feat(coupons): validate a coupon at checkout', 'refactor(orders): split the service from the routes', 'docs(api): describe the error codes',
    'fix(search): escape the query in the full-text match', 'feat(shipping): quote rates from two carriers', 'test(auth): cover the token refresh race',
    'chore(ci): run migrations on a fresh database', 'fix(webhooks): retry with backoff on a 5xx', 'feat(admin): export orders as CSV',
    'fix(coupons): one use per customer', 'perf(orders): page the list with a cursor', 'feat(metrics): count failed payments',
    'fix(auth): lock an account after ten failed sign-ins', 'refactor(db): move queries into repositories', 'feat(inventory): reserve stock while paying'
  ],
  docs: [
    'docs(guide): write the getting started page', 'docs(api): list every order endpoint', 'docs(web): add screenshots of checkout',
    'fix(links): point to the new API pages', 'docs(faq): answer the coupon questions', 'chore(site): bump the docs theme',
    'docs(deploy): explain the staging setup', 'fix(typo): spell webhook the same way everywhere', 'docs(auth): describe magic links',
    'docs(release): notes for 2.3', 'feat(site): search across every guide', 'docs(payments): show the retry rules',
    'fix(nav): keep the sidebar open on mobile', 'docs(i18n): how to add a language', 'docs(admin): export orders as CSV',
    'chore(ci): check links on every push', 'docs(api): show error codes in a table', 'docs(guide): a page on local setup',
    'fix(code): copy button on every snippet', 'docs(style): one voice for every page'
  ],
  acme: [
    'chore(repo): add web, api and docs to the workspace', 'ci: run each package in its own job', 'chore(deps): bump node to 20.14',
    'build: share one tsconfig base', 'ci: cache npm per lockfile', 'chore(release): set the 2.3 milestone',
    'feat(scripts): one command to start every service', 'fix(scripts): wait for the database before the API', 'docs(readme): describe the folders',
    'chore(editor): add the recommended extensions', 'ci: deploy docs on a tag', 'build: pin pnpm to 9.4',
    'chore(env): example env file for each service', 'fix(ci): run e2e tests after the build', 'feat(tools): a seed script for demo data',
    'chore(lint): share one eslint config', 'ci: nightly dependency check', 'fix(scripts): stop every service on Ctrl+C',
    'build(docker): one compose file for local work', 'chore(release): changelog from commit messages'
  ]
}
const BODIES = [
  'The old code read the value once at start.\nNow it reads it on every change.',
  'Found while testing on a slow network.',
  'A small step towards the new checkout.',
  'Reviewed with the design team.'
]
const FEATURE_NAMES = {
  web: ['coupon-codes', 'saved-cards', 'order-history', 'address-book', 'gift-wrap', 'search-filters', 'size-guide',
    'one-click-reorder', 'stock-alerts', 'store-pickup', 'promo-banner', 'review-photos', 'wishlist-share', 'returns-form'],
  api: ['refund-flow', 'rate-limits', 'order-events', 'carrier-quotes', 'token-rotation', 'stock-sync', 'audit-log',
    'bulk-export', 'webhook-retries', 'price-rules', 'tax-service', 'slow-queries'],
  docs: ['api-reference', 'setup-guide', 'faq-update', 'search-index', 'dark-theme', 'release-notes'],
  acme: ['ci-matrix', 'dev-scripts', 'compose-file', 'lint-config', 'node-upgrade', 'seed-data']
}

/*
 * More subjects, built from a type, a scope and a thing of that scope, so no subject repeats down a history of 372
 * commits. A history takes the hand-written subjects above first, then these, in a seeded order of their own.
 */
const GEN = {
  web: {
    things: {
      cart: ['coupon field', 'line totals', 'item count badge', 'empty cart page', 'quantity stepper', 'cart drawer'],
      checkout: ['address step', 'delivery options', 'order review', 'payment step', 'gift message', 'billing form'],
      login: ['sign-in form', 'password reset link', 'session banner', 'two-factor prompt', 'sign-up link'],
      search: ['filter chips', 'result count', 'sort menu', 'empty results page', 'search box'],
      product: ['size picker', 'image gallery', 'stock note', 'price block', 'related items row'],
      account: ['order list', 'address book', 'saved cards page', 'profile form', 'email settings'],
      ui: ['header', 'footer links', 'toast', 'modal', 'date picker', 'tooltip']
    },
    forms: [['feat', 'show the {} on small screens'], ['feat', 'add a loading state to the {}'], ['fix', 'keep the {} in view on scroll'],
      ['fix', 'stop the {} from jumping on load'], ['fix', 'give the {} a visible focus ring'], ['style', 'align the {} with the grid'],
      ['refactor', 'move the {} into its own component'], ['test', 'cover the {} in the e2e suite'], ['perf', 'render the {} only when visible'],
      ['fix', 'translate every string of the {}']]
  },
  api: {
    things: {
      orders: ['order total', 'cancel reason', 'order status', 'order note', 'line item', 'delivery address'],
      auth: ['magic link', 'login attempt', 'session id', 'reset code'],
      payments: ['refund request', 'payment intent', 'currency code', 'charge receipt', 'card brand'],
      webhooks: ['event payload', 'delivery log', 'retry count', 'event type'],
      shipping: ['carrier quote', 'parcel weight', 'tracking number', 'delivery window'],
      catalog: ['product slug', 'stock count', 'price list', 'variant id'],
      coupons: ['coupon code', 'discount rule', 'expiry date'],
      admin: ['CSV export', 'user search', 'role list']
    },
    forms: [['feat', 'expose the {} in the admin API'], ['fix', 'validate the {} before saving'], ['fix', 'return 400 for a bad {}'],
      ['feat', 'log the {} with the request id'], ['perf', 'cache the {} for a minute'], ['test', 'cover the {} with tests'],
      ['refactor', 'move the {} into its own module'], ['docs', 'describe the {} in the schema'], ['feat', 'keep the {} in the audit log'],
      ['fix', 'accept an empty {}']]
  },
  docs: {
    things: {
      guide: ['install page', 'first steps page', 'upgrade page', 'glossary', 'local setup page', 'migration page'],
      api: ['orders page', 'auth page', 'errors table', 'webhooks page', 'rate limits page', 'pagination page', 'coupons page'],
      site: ['sidebar', 'search box', 'footer', 'code blocks', 'home page', 'version switcher', '404 page'],
      faq: ['shipping answers', 'returns answers', 'account answers', 'payment answers'],
      deploy: ['staging page', 'rollback page', 'secrets page']
    },
    forms: [['docs', 'rewrite the {}'], ['fix', 'repair the links of the {}'], ['docs', 'add screenshots to the {}'], ['docs', 'shorten the {}'],
      ['style', 'use one heading style in the {}'], ['fix', 'spell-check the {}'], ['docs', 'add a table of contents to the {}'],
      ['docs', 'link the {} from the home page'], ['fix', 'update the code samples of the {}'], ['docs', 'translate the {} into German'],
      ['fix', 'add alt text to the images of the {}'], ['docs', 'review the {} with support'], ['chore', 'move the {} into its own folder']]
  },
  acme: {
    things: {
      ci: ['test job', 'build cache', 'deploy job', 'lint job', 'release job', 'e2e job', 'nightly job'],
      scripts: ['dev script', 'seed script', 'clean script', 'setup script', 'backup script', 'reset script'],
      deps: ['lockfile', 'node version', 'pnpm version', 'TypeScript version', 'eslint version', 'Docker base image'],
      repo: ['editor config', 'git hooks', 'compose file', 'env example', 'codeowners file', 'issue templates', 'PR template']
    },
    forms: [['chore', 'update the {}'], ['fix', 'fix the {} on Windows'], ['fix', 'fix the {} on Linux'], ['docs', 'explain the {}'],
      ['refactor', 'simplify the {}'], ['chore', 'tidy the {}'], ['ci', 'check the {} in CI'], ['chore', 'review the {}'],
      ['build', 'share the {} across packages'], ['fix', 'make the {} work offline'], ['chore', 'move the {} into tools'],
      ['docs', 'add comments to the {}'], ['test', 'test the {} in CI']]
  }
}
function generatedSubjects(key) {
  const { things, forms } = GEN[key]
  const all = []
  for (const [scope, list] of Object.entries(things)) for (const thing of list) for (const [type, form] of forms) all.push(`${type}(${scope}): ${form.replace('{}', thing)}`)
  const rnd = seeded('subjects/' + key)
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[all[i], all[j]] = [all[j], all[i]]
  }
  return all
}

const FILES = {
  web: ['src/cart/cart.ts', 'src/cart/summary.tsx', 'src/checkout/address-form.tsx', 'src/checkout/pay.tsx', 'src/login/redirect.ts',
    'src/ui/grid.tsx', 'src/router/index.ts', 'src/i18n/de.json', 'src/search/highlight.ts', 'src/account/orders.tsx'],
  api: ['src/orders/routes.ts', 'src/orders/service.ts', 'src/auth/tokens.ts', 'src/payments/retry.ts', 'src/db/schema.sql',
    'src/webhooks/sign.ts', 'src/coupons/validate.ts', 'src/http/errors.ts'],
  docs: ['guide/getting-started.md', 'api/orders.md', 'faq.md', 'deploy/staging.md', 'auth/magic-links.md', 'site/config.ts'],
  acme: ['package.json', '.github/workflows/ci.yml', 'scripts/dev.sh', 'tsconfig.base.json', 'docker-compose.yml', 'README.md']
}

/* ---------- the history of a repo ---------- */
const HISTORY_SIZE = 372
const histories = new Map()

/** The newest commits of web, oldest first: the subjects the cover and the screenshots show at the top of the graph. */
const WEB_TOP = {
  main1: 'fix(cart): round the tax per line, not per order', feat1: 'feat(checkout): split the form into three steps',
  fix1: 'fix(login): keep the redirect target after a failed sign-in', feat2: 'feat(checkout): show the order summary beside each step',
  main2: 'chore(deps): bump vite to 5.4.2', fix2: 'test(login): cover the redirect after a session timeout', feat3: 'feat(checkout): pay with a saved card',
  i18n: 'feat(i18n): add German and Dutch strings for checkout', feat4: 'feat(checkout): remember the last shipping address',
  featured: 'feat(cart): keep the coupon after a reload', fix3: 'fix(login): send the user back to the page they asked for',
  feat5: 'test(cart): cover a coupon that expires during checkout'
}

/** The commits of a repo, newest first (children before parents), each with its labels. No subject repeats. */
export function history(repoPath) {
  if (histories.has(repoPath)) return histories.get(repoPath)
  const repo = REPOS.find((r) => r.path === repoPath) || REPOS[0]
  const key = repo.name
  const rnd = seeded('acme/' + key)
  const byHash = new Map()
  const forward = []
  // The subjects in the order a history takes them; those of the top of web are kept for it.
  const reserved = new Set(key === 'web' ? Object.values(WEB_TOP) : [])
  const queue = [...SUBJECTS[key], ...generatedSubjects(key)].filter((s, i, all) => !reserved.has(s) && all.indexOf(s) === i)
  let subjectAt = 0
  const nextSubject = () => {
    if (subjectAt >= queue.length) throw new Error(`demo-data: not enough commit subjects for ${key}`)
    return queue[subjectAt++]
  }
  // A commit made with AUTO gets its subject at the end, newest first, so the hand-written subjects are at the top.
  const AUTO = null
  const features = FEATURE_NAMES[key]
  // The time of the first commit: about 90 days before the clock; each commit is 2 to 9 hours after the one before.
  let t = Math.floor(NOW / 1000) - 92 * 86400
  const commit = (parents, subject, extra = {}) => {
    t += Math.floor((2 + rnd() * 5) * 3600) + 1037
    const author = pick(rnd, AUTHORS)
    const c = { hash: hexOf(rnd), parents, author: author.name, email: author.email, timestamp: t, subject, body: rnd() < 0.3 ? pick(rnd, BODIES) : '', labels: [], ...extra }
    forward.push(c)
    byHash.set(c.hash, c)
    return c.hash
  }
  const label = (hash, ...labels) => byHash.get(hash).labels.push(...labels)
  let main = commit([], 'chore: initial commit')
  let pr = 180
  let feature = 0
  const active = []
  const tail = 16
  // The random part: commits on main, and feature branches that branch off main and come back with a merge.
  while (forward.length < HISTORY_SIZE - tail) {
    const r = rnd()
    if (active.length === 0 ? r < 0.55 : r < 0.34) {
      main = commit([main], AUTO)
    } else if (active.length < 2 && (active.length === 0 || r < 0.44)) {
      active.push({ name: (rnd() < 0.7 ? 'feat/' : 'fix/') + features[feature++ % features.length], tip: main, count: 0 })
    } else if (active.length) {
      const f = pick(rnd, active)
      if (f.count >= 2 && rnd() < 0.4) {
        main = commit([main, f.tip], `Merge pull request #${pr++} from acme/${f.name}`)
        active.splice(active.indexOf(f), 1)
      } else {
        f.tip = commit([f.tip], AUTO)
        f.count++
      }
    }
  }
  for (const f of active) main = commit([main, f.tip], `Merge pull request #${pr++} from acme/${f.name}`)
  // The last merge of the random part carries the older tag.
  const older = [...forward].reverse().find((c) => c.parents.length === 2) || forward[forward.length - 1]
  older.labels.push([key === 'api' ? 'tag: v1.8.0' : 'tag: v2.3.0', 'tag'])
  let featured = null
  // The commits a detached worktree stands at (LINKED_WORKTREES).
  const marks = {}
  if (key === 'api') {
    // api: feat/order-cancel runs long beside main and takes main in once; fix/token-rotation comes back with a merge;
    // perf/order-index stays open; v1.9.0 is on main below its tip.
    let feat = main
    let perf = main
    feat = commit([feat], AUTO)
    main = commit([main], AUTO)
    perf = commit([perf], AUTO)
    let fix = main
    feat = commit([feat], AUTO)
    fix = commit([fix], AUTO)
    fix = commit([fix], AUTO)
    main = commit([main, fix], `Merge pull request #${pr++} from acme/fix/token-rotation`)
    main = commit([main], 'chore(release): 1.9.0')
    label(main, ['tag: v1.9.0', 'tag'])
    marks.bisect = main
    perf = commit([perf], AUTO)
    label(perf, ['perf/order-index', 'local'])
    feat = commit([feat, main], "Merge branch 'main' into feat/order-cancel")
    feat = commit([feat], AUTO)
    label(feat, ['origin/feat/order-cancel', 'remote'])
    main = commit([main], AUTO)
    label(main, ['HEAD -> main', 'head'], ['origin/main', 'remote'])
    feat = commit([feat], AUTO)
    label(feat, ['feat/order-cancel', 'local'])
  } else {
    // web (and the repos no image shows): feat/checkout and fix/login-redirect are open beside main; release/2.4 starts
    // at the tip of main.
    const top = (name) => (key === 'web' ? WEB_TOP[name] : AUTO)
    let fix = main
    let feat = main
    main = commit([main], top('main1'))
    feat = commit([feat], top('feat1'))
    fix = commit([fix], top('fix1'))
    feat = commit([feat], top('feat2'))
    main = commit([main], top('main2'))
    fix = commit([fix], top('fix2'))
    feat = commit([feat], top('feat3'))
    main = commit([main, commit([main], top('i18n'))], `Merge pull request #${pr++} from acme/feat/i18n-checkout`)
    marks.review = main
    feat = commit([feat], top('feat4'))
    label(feat, ['origin/feat/checkout', 'remote'])
    featured = commit([feat], top('featured'), {
      body: key === 'web' ? 'A coupon was lost when the page reloaded during checkout.\nThe cart now stores the code with the items and checks it again on load.' : '',
      featured: true
    })
    fix = commit([fix], top('fix3'))
    label(fix, ['fix/login-redirect', 'local'])
    main = commit([main], 'chore(release): 2.4.0-rc.1')
    label(main, ['HEAD -> main', 'head'], ['release/2.4', 'local'], ['origin/main', 'remote'], ['tag: v2.4.0-rc.1', 'tag'])
    feat = commit([featured], top('feat5'))
    label(feat, ['feat/checkout', 'local'])
  }
  for (let i = forward.length - 1; i >= 0; i--) if (forward[i].subject === AUTO) forward[i].subject = nextSubject()
  if (new Set(forward.map((c) => c.subject)).size !== forward.length) throw new Error(`demo-data: a commit subject of ${key} repeats`)
  // The newest commit is 1 hour 47 minutes before the clock: every time moves by the same amount.
  const shift = Math.floor(NOW / 1000) - 6433 - forward[forward.length - 1].timestamp
  for (const c of forward) c.timestamp += shift
  // Newest first. Each commit is newer than its parents, so this order puts children before parents.
  const list = forward.slice().reverse()
  const result = { list, byHash, featured, head: main, marks }
  histories.set(repoPath, result)
  return result
}

/** The commits that `tips` reach, in the order of the history. */
export function reachable(repoPath, tips) {
  const { list, byHash } = history(repoPath)
  const seen = new Set()
  const stack = tips.slice()
  while (stack.length) {
    const h = stack.pop()
    if (!h || seen.has(h)) continue
    seen.add(h)
    for (const p of byHash.get(h)?.parents || []) stack.push(p)
  }
  return list.filter((c) => seen.has(c.hash))
}

/** The hash a label points at: `main`, `origin/main`, `v2.3.0` and the others. */
export function resolveRef(repoPath, name) {
  const { list } = history(repoPath)
  const want = String(name).replace(/^refs\/(heads|remotes|tags)\//, '')
  const found = list.find((c) => c.labels.some(([text]) => text.replace(/^HEAD -> /, '').replace(/^tag: /, '') === want))
  return found ? found.hash : null
}

/** Git's own relative date (`%ar`) at the fixed clock. */
export function relative(ts) {
  const s = Math.max(0, Math.floor(NOW / 1000) - ts)
  const plural = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'} ago`
  if (s < 90) return plural(s, 'second')
  const m = Math.round(s / 60)
  if (m < 90) return plural(m, 'minute')
  const h = Math.round(m / 60)
  if (h < 36) return plural(h, 'hour')
  const d = Math.round(h / 24)
  if (d < 14) return plural(d, 'day')
  if (d < 70) return plural(Math.round(d / 7), 'week')
  if (d < 365) return plural(Math.round(d / 30), 'month')
  return plural(Math.round(d / 365), 'year')
}

/** The lanes of the graph: the worker's own layout (src/graph.ts), children before parents. */
export function layoutGraph(commits) {
  const COLORS = 8
  let lanes = []
  let laneColors = []
  let nextColor = 0
  const rows = []
  for (const commit of commits) {
    const before = lanes.slice()
    const beforeColors = laneColors.slice()
    let lane = before.indexOf(commit.hash)
    let color
    if (lane === -1) {
      lane = before.indexOf(null)
      if (lane === -1) lane = before.length
      color = nextColor++ % COLORS
    } else color = beforeColors[lane]
    const top = []
    const bottom = []
    for (let i = 0; i < before.length; i++) {
      if (before[i] === null) continue
      const arrives = before[i] === commit.hash
      top.push({ from: i, to: arrives ? lane : i, color: beforeColors[i] })
      if (!arrives) bottom.push({ from: i, to: i, color: beforeColors[i] })
    }
    const after = before.map((hash) => (hash === commit.hash ? null : hash))
    const afterColors = beforeColors.slice()
    commit.parents.forEach((parent, index) => {
      let target = after.indexOf(parent)
      if (target === -1) {
        target = index === 0 ? lane : after.indexOf(null)
        if (target === -1) target = after.length
        after[target] = parent
        afterColors[target] = index === 0 ? color : nextColor++ % COLORS
      }
      bottom.push({ from: lane, to: target, color: afterColors[target] })
    })
    while (after.length > 0 && after[after.length - 1] === null) {
      after.pop()
      afterColors.pop()
    }
    lanes = after
    laneColors = afterColors
    rows.push({ lane, color, top, bottom, width: Math.max(before.length, after.length, lane + 1) })
  }
  return rows
}

/* ---------- the files of a commit ---------- */
// Short paths, so the commit details pane shows each file name whole.
const FEATURED_FILES = [
  { path: 'cart/coupon.ts', status: 'M', added: 9, removed: 3 },
  { path: 'cart/storage.ts', status: 'A', added: 14, removed: 0 },
  { path: 'cart/coupon.test.ts', status: 'M', added: 11, removed: 1 }
]
const FEATURED_DIFFS = {
  'cart/coupon.ts': [
    'diff --git a/cart/coupon.ts b/cart/coupon.ts', 'index 3f2a9c1..8be04d7 100644', '--- a/cart/coupon.ts', '+++ b/cart/coupon.ts',
    '@@ -1,16 +1,22 @@',
    " import { Cart, Coupon } from './types'",
    " import { fetchCoupon } from '../api/coupons'",
    "+import { loadCart, saveCart } from './storage'",
    ' ',
    ' export async function applyCoupon(cart: Cart, code: string): Promise<Cart> {',
    '   const coupon = await fetchCoupon(code.trim().toUpperCase())',
    '-  if (!coupon) return cart',
    "-  return { ...cart, coupon }",
    "+  if (!coupon || coupon.expiresAt < Date.now()) return cart",
    '+  const next = { ...cart, coupon }',
    '+  saveCart(next)',
    '+  return next',
    ' }',
    ' ',
    '-export function clearCoupon(cart: Cart): Cart {',
    '+export async function restoreCart(): Promise<Cart> {',
    '+  const cart = loadCart()',
    '+  if (!cart.coupon) return cart',
    '+  return applyCoupon({ ...cart, coupon: null }, cart.coupon.code)',
    '+}',
    '+',
    '+export function clearCoupon(cart: Cart): Cart {',
    '   return { ...cart, coupon: null }',
    ' }'
  ].join('\n') + '\n',
  'cart/storage.ts': [
    'diff --git a/cart/storage.ts b/cart/storage.ts', 'new file mode 100644', 'index 0000000..51c7e2a', '--- /dev/null', '+++ b/cart/storage.ts',
    '@@ -0,0 +1,14 @@',
    "+import { Cart, emptyCart } from './types'",
    '+',
    "+const KEY = 'acme.cart.v2'",
    '+',
    '+export function saveCart(cart: Cart): void {',
    '+  localStorage.setItem(KEY, JSON.stringify(cart))',
    '+}',
    '+',
    '+export function loadCart(): Cart {',
    '+  const raw = localStorage.getItem(KEY)',
    '+  if (!raw) return emptyCart()',
    '+  try { return JSON.parse(raw) } catch { return emptyCart() }',
    '+}',
    '+'
  ].join('\n') + '\n',
  'cart/coupon.test.ts': [
    'diff --git a/cart/coupon.test.ts b/cart/coupon.test.ts', 'index 77d0e1b..c3a9f52 100644', '--- a/cart/coupon.test.ts', '+++ b/cart/coupon.test.ts',
    '@@ -20,6 +20,16 @@ describe(\'applyCoupon\', () => {',
    "   it('ignores an unknown code', async () => {",
    "     expect(await applyCoupon(cart, 'NOPE')).toBe(cart)",
    '   })',
    "+  it('keeps the coupon after a reload', async () => {",
    "+    await applyCoupon(cart, 'SUMMER10')",
    '+    const again = await restoreCart()',
    "+    expect(again.coupon?.code).toBe('SUMMER10')",
    '+  })',
    ' })'
  ].join('\n') + '\n'
}

/** The changed files of a commit: three files for the featured commit, one to three for the others. */
export function commitFiles(repoPath, hash) {
  const h = history(repoPath)
  if (hash === h.featured) return FEATURED_FILES.map((f) => ({ ...f }))
  const repo = REPOS.find((r) => r.path === repoPath) || REPOS[0]
  const rnd = seeded(hash)
  const pool = FILES[repo.name].slice()
  const n = 1 + Math.floor(rnd() * 3)
  const files = []
  for (let i = 0; i < n; i++) {
    const path = pool.splice(Math.floor(rnd() * pool.length), 1)[0]
    const added = 1 + Math.floor(rnd() * 18)
    const removed = Math.floor(rnd() * 8)
    files.push({ path, status: 'M', added, removed })
  }
  return files
}

/** The diff of one file of a commit. */
export function commitFileDiff(repoPath, hash, path) {
  const h = history(repoPath)
  if (hash === h.featured && FEATURED_DIFFS[path]) return FEATURED_DIFFS[path]
  const c = h.byHash.get(hash)
  const words = (c ? c.subject : 'update').replace(/^[a-z]+(\([^)]*\))?: /, '')
  return [
    `diff --git a/${path} b/${path}`, 'index 1a2b3c4..5d6e7f8 100644', `--- a/${path}`, `+++ b/${path}`,
    '@@ -8,7 +8,8 @@',
    ' export const settings = {',
    '   retries: 2,',
    '-  timeoutMs: 5000,',
    '+  timeoutMs: 8000,',
    `+  // ${words}`,
    '   verbose: false',
    ' }'
  ].join('\n') + '\n'
}

/** The working tree of a repo: a few changed files for the Changes section. */
export function status(repoPath) {
  const repo = REPOS.find((r) => r.path === repoPath) || REPOS[0]
  const sets = {
    web: { staged: [['src/cart/summary.tsx', 'M', 12, 3]], changes: [['src/checkout/address-form.tsx', 'M', 7, 2], ['src/i18n/de.json', 'M', 4, 0], ['src/checkout/steps.ts', 'U']] },
    api: { staged: [], changes: [['src/orders/service.ts', 'M', 5, 1], ['src/orders/cancel.test.ts', 'U']] },
    docs: { staged: [], changes: [['guide/checkout.md', 'M', 18, 4]] },
    acme: { staged: [], changes: [['package.json', 'M', 2, 2]] }
  }[repo.name]
  const entry = ([path, letter, added, removed]) => (added === undefined ? { path, letter } : { path, letter, added, removed })
  return { branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, operation: null, staged: sets.staged.map(entry), changes: sets.changes.map(entry), conflicts: [] }
}
