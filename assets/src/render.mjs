#!/usr/bin/env node
// Makes the store images of GitLanes: the cover from cover.html, the three screenshots and the demo GIF from window.html.
//
//   node assets/src/render.mjs            the four store images: the cover and the three screenshots
//   node assets/src/render.mjs cover      one image: cover, commit-graph, repositories, with-message or demo
//
// The demo GIF is made only when it is named (`node assets/src/render.mjs demo`): the README keeps the GIF it has.
//
// Needs Node 22 or later, the Google Chrome app (/Applications/Google Chrome.app, or the path in CHROME_PATH) and,
// for the demo GIF and a PNG over its size limit, ffmpeg. No package: Chrome runs headless with a profile of its own
// in a temporary folder, and this script drives it over the DevTools protocol.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')
const ASSETS = join(REPO, 'assets')
const KB = 1024

/** Each image: its file, the page and scene that draw it, its theme, and its size limit in bytes. */
const IMAGES = {
  cover: { out: 'cover.png', page: 'cover.html', scene: 'cover', theme: 'dark', limit: 1024 * KB },
  'commit-graph': { out: 'screenshots/commit-graph.png', page: 'window.html', scene: 'commit-graph', theme: 'dark', limit: 1536 * KB },
  repositories: { out: 'screenshots/repositories.png', page: 'window.html', scene: 'repositories', theme: 'dark', limit: 1536 * KB },
  'with-message': { out: 'screenshots/with-message.png', page: 'window.html', scene: 'with-message', theme: 'light', limit: 1536 * KB },
  demo: { out: 'demo.gif', page: 'window.html', scene: 'demo', theme: 'dark', limit: 1500 * KB }
}
// The images the command makes when it names none: the cover and the screenshots of the store page.
const STORE = ['cover', 'commit-graph', 'repositories', 'with-message']
// The frames of the demo GIF and how long each one shows, in seconds (10.4 s in all).
const DEMO_FRAMES = [2.0, 1.4, 1.0, 1.8, 1.0, 1.2, 2.0]

function die(line) {
  console.error(line)
  process.exit(1)
}

const names = process.argv.slice(2)
for (const n of names) if (!IMAGES[n]) die(`Unknown image "${n}". Pick from: ${Object.keys(IMAGES).join(', ')}.`)
const wanted = names.length ? names : STORE

const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
if (!existsSync(chrome)) die(`Google Chrome not found at ${chrome}: install it, or set CHROME_PATH to the Chrome program.`)
const hasFfmpeg = () => spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
if (wanted.includes('demo') && !hasFfmpeg()) die('ffmpeg not found: install it (brew install ffmpeg) to make the demo GIF.')
if (typeof WebSocket !== 'function') die('This script needs Node 22 or later (for its WebSocket).')

/* ---------- a static server for the repo, so the window can fetch the two pages ---------- */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' }
const server = createServer((req, res) => {
  const path = resolve(REPO, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname))
  if ((path !== REPO && !path.startsWith(REPO + sep)) || !existsSync(path) || !statSync(path).isFile()) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' })
  res.end(readFileSync(path))
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${server.address().port}/assets/src/`

/* ---------- headless Chrome over the DevTools protocol ---------- */
const profile = mkdtempSync(join(tmpdir(), 'gitlanes-render-'))
const proc = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', '--mute-audio', '--font-render-hinting=none',
  // One rasterizer on the CPU and one color profile, so two renders give the same pixels.
  '--disable-gpu', '--disable-gpu-compositing', '--force-color-profile=srgb', '--disable-smooth-scrolling', 'about:blank'
], { stdio: 'ignore' })
const cleanup = () => {
  try { proc.kill() } catch { /* already gone */ }
  server.close()
  try { rmSync(profile, { recursive: true, force: true }) } catch { /* the temp folder goes later */ }
}
process.on('exit', cleanup)

let port = null
for (let i = 0; i < 100 && !port; i++) {
  const file = join(profile, 'DevToolsActivePort')
  if (existsSync(file)) port = Number(readFileSync(file, 'utf8').split('\n')[0]) || null
  if (!port) await new Promise((done) => setTimeout(done, 100))
}
if (!port) die('Google Chrome did not start in headless mode.')
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((done, fail) => { ws.onopen = done; ws.onerror = () => fail(new Error('DevTools connection failed')) })
let seq = 0
const pending = new Map()
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data)
  const p = msg.id && pending.get(msg.id)
  if (!p) return
  pending.delete(msg.id)
  if (msg.error) p.fail(new Error(msg.error.message))
  else p.done(msg.result)
}
const cdp = (method, params = {}) => new Promise((done, fail) => {
  const id = ++seq
  pending.set(id, { done, fail })
  ws.send(JSON.stringify({ id, method, params }))
})
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

await cdp('Page.enable')
await cdp('Runtime.enable')
// The same picture on every machine: one time zone, one locale, the page always focused.
await cdp('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
await cdp('Emulation.setLocaleOverride', { locale: 'en-US' })
await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })

/** Draws a scene of a page and returns it as PNG bytes. */
async function shoot(page, scene, theme, frame, gif) {
  const [w, h, scale] = gif ? [960, 600, 2] : [1600, 1000, 1]
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false })
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
  await cdp('Page.navigate', { url: `${base}${page}?scene=${scene}&theme=${theme}&frame=${frame}` })
  let title = ''
  for (let i = 0; i < 600; i++) {
    await sleep(100)
    const r = await cdp('Runtime.evaluate', { expression: 'document.title', returnByValue: true }).catch(() => null)
    title = r && r.result ? r.result.value : ''
    if (title === 'ready' || title.startsWith('error')) break
  }
  if (title !== 'ready') throw new Error(`scene ${scene} frame ${frame}: ${title || 'timed out'}`)
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  return Buffer.from(shot.data, 'base64')
}

const ffmpeg = (args) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error('ffmpeg failed: ' + args.join(' '))
}

/** Writes a PNG; one over its limit is written again with fewer colors (never a smaller window). */
function writePng(file, png, limit) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, png)
  if (png.length <= limit) return
  if (!hasFfmpeg()) die(`${file} is ${Math.round(png.length / KB)} KB, over ${limit / KB} KB, and ffmpeg is not there to make it smaller.`)
  const tmp = file.replace(/\.png$/, '.small.png')
  ffmpeg(['-i', file, '-vf', 'split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none', tmp])
  renameSync(tmp, file)
}

async function makeDemo(file) {
  const dir = mkdtempSync(join(tmpdir(), 'gitlanes-demo-'))
  try {
    let list = ''
    for (let n = 0; n < DEMO_FRAMES.length; n++) {
      writeFileSync(join(dir, `frame-${n}.png`), await shoot('window.html', 'demo', 'dark', n, true))
      list += `file 'frame-${n}.png'\nduration ${DEMO_FRAMES[n]}\n`
    }
    // The concat list needs the last file twice so its duration counts.
    list += `file 'frame-${DEMO_FRAMES.length - 1}.png'\n`
    writeFileSync(join(dir, 'frames.txt'), list)
    if (process.env.KEEP_FRAMES) for (let n = 0; n < DEMO_FRAMES.length; n++) writeFileSync(join(process.env.KEEP_FRAMES, `frame-${n}.png`), readFileSync(join(dir, `frame-${n}.png`)))
    const scale = 'scale=800:500:flags=lanczos'
    ffmpeg(['-f', 'concat', '-safe', '0', '-i', join(dir, 'frames.txt'), '-vf', `${scale},palettegen=max_colors=128:stats_mode=full`, join(dir, 'palette.png')])
    ffmpeg(['-f', 'concat', '-safe', '0', '-i', join(dir, 'frames.txt'), '-i', join(dir, 'palette.png'),
      '-lavfi', `${scale}[x];[x][1:v]paletteuse=dither=none`, '-loop', '0', '-fps_mode', 'vfr', file])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

try {
  for (const name of wanted) {
    const img = IMAGES[name]
    const file = join(ASSETS, img.out)
    if (name === 'demo') await makeDemo(file)
    else writePng(file, await shoot(img.page, img.scene, img.theme, 0, false), img.limit)
    const size = statSync(file).size
    console.log(`${img.out}: ${Math.round(size / KB)} KB`)
    if (size > img.limit) die(`${img.out} is over its limit of ${img.limit / KB} KB.`)
  }
} catch (e) {
  die(String(e && e.message ? e.message : e))
} finally {
  ws.close()
}
process.exit(0)
