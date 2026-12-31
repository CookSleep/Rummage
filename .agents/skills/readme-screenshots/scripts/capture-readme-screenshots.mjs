import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const SKILL_DIR = path.resolve(SCRIPT_DIR, '..')
const REPO_ROOT = path.resolve(SKILL_DIR, '..', '..', '..')
const COPY_FILE = path.join(SKILL_DIR, 'references', 'demo-copy.json')
const FIXTURE_DIR = path.join(SKILL_DIR, 'resources', 'demo-fixture')
const OUT_DIR = path.join(REPO_ROOT, 'docs', 'images')
const PKG_FILE = path.join(REPO_ROOT, 'package.json')

const DESKTOP_VIEWPORT = { width: 1480, height: 790, deviceScaleFactor: 2, mobile: false }
const MOBILE_VIEWPORT = { width: 390, height: 812, deviceScaleFactor: 3, mobile: true }
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36'
const JPEG_QUALITY = 90
const VALID_LOCALES = ['zh-CN', 'en', 'ru']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function parseArgs(argv) {
  const args = { locale: 'all', url: '', browser: '' }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    const next = argv[i + 1]
    if (flag === '--locale' && next) { args.locale = next; i++ }
    else if (flag === '--url' && next) { args.url = next; i++ }
    else if (flag === '--browser' && next) { args.browser = next; i++ }
    else if (flag === '--help' || flag === '-h') {
      console.log('Usage: node capture-readme-screenshots.mjs [--locale all|zh-CN|en|ru] [--url <url>] [--browser <path>]')
      process.exit(0)
    }
  }
  if (args.locale !== 'all' && !VALID_LOCALES.includes(args.locale)) {
    throw new Error(`Invalid --locale: ${args.locale}`)
  }
  return args
}

function removeDirSafe(dirPath) {
  try {
    fs.rmSync(dirPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch (err) {
    console.warn(`Warning: failed to remove temp dir ${dirPath}: ${err.message}`)
  }
}

function findPlaywrightChromium() {
  const roots = [
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    '/root/.cache/ms-playwright',
  ]
  for (const root of roots) {
    if (!fs.existsSync(root)) continue
    for (const [prefix, rels] of [
      ['chromium_headless_shell-', ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell', 'chrome-win/headless_shell.exe']],
      ['chromium-', ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-win/chrome.exe']],
    ]) {
      const dirs = fs.readdirSync(root).filter((d) => d.startsWith(prefix)).sort().reverse()
      for (const dir of dirs) {
        for (const rel of rels) {
          const candidate = path.join(root, dir, rel)
          if (fs.existsSync(candidate)) return candidate
        }
      }
    }
  }
  return ''
}

function findBrowser(explicitPath) {
  if (explicitPath) {
    if (!fs.existsSync(explicitPath)) throw new Error(`Browser not found: ${explicitPath}`)
    return explicitPath
  }
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        ]
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  const found = candidates.find((p) => fs.existsSync(p)) || findPlaywrightChromium()
  if (!found) throw new Error('Could not locate Chrome or Edge. Pass --browser <path>.')
  return found
}

async function startViteServer() {
  const port = await getFreePort()
  const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
  const proc = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: REPO_ROOT,
    env: { ...process.env },
    stdio: 'ignore',
  })
  const url = `http://127.0.0.1:${port}/`
  for (let i = 0; i < 60; i++) {
    if (proc.exitCode !== null) throw new Error(`Vite dev server exited early with code ${proc.exitCode}`)
    try {
      const res = await fetch(url)
      if (res.ok) return { proc, url }
    } catch {}
    await sleep(200)
  }
  proc.kill()
  throw new Error(`Vite dev server failed to start on ${url}`)
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.nextId = 1
    this.pending = new Map()
    this.events = new Map()
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl)
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true })
      this.ws.addEventListener('error', reject, { once: true })
    })
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id) {
        const entry = this.pending.get(msg.id)
        if (!entry) return
        this.pending.delete(msg.id)
        if (msg.error) entry.reject(new Error(`${entry.method}: ${msg.error.message}`))
        else entry.resolve(msg.result)
      } else if (msg.method) {
        const listeners = this.events.get(msg.method)
        if (listeners) for (const fn of [...listeners]) fn(msg.params)
      }
    })
  }

  on(method, fn) {
    if (!this.events.has(method)) this.events.set(method, new Set())
    this.events.get(method).add(fn)
    return () => this.events.get(method)?.delete(fn)
  }

  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  waitForEvent(method, timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.events.get(method)?.delete(handler)
        reject(new Error(`Timeout waiting for ${method}`))
      }, timeoutMs)
      const handler = (params) => {
        clearTimeout(timer)
        this.events.get(method)?.delete(handler)
        resolve(params)
      }
      if (!this.events.has(method)) this.events.set(method, new Set())
      this.events.get(method).add(handler)
    })
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`)
    }
    return res.result?.value
  }

  async screenshotJpeg(filePath) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'jpeg', quality: JPEG_QUALITY })
    const buf = Buffer.from(data, 'base64')
    fs.writeFileSync(filePath, buf)
    console.log(`Saved: ${path.relative(REPO_ROOT, filePath)} (${Math.round(buf.length / 1024)} KB)`)
  }

  close() {
    try { this.ws?.close() } catch {}
  }
}

async function launchBrowser(browserPath, debugPort, profileDir) {
  fs.rmSync(profileDir, { recursive: true, force: true })
  fs.mkdirSync(profileDir, { recursive: true })
  const isHeadlessShell = path.basename(browserPath).includes('headless')
  const proc = spawn(browserPath, [
    ...(isHeadlessShell ? [] : ['--headless=new']),
    ...(process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--no-proxy-server',
    '--password-store=basic',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-sync',
    '--hide-scrollbars',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ], { stdio: 'ignore' })

  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`)
      const target = (await res.json()).find((item) => item.type === 'page')
      if (target) return { proc, wsUrl: target.webSocketDebuggerUrl }
    } catch {}
    await sleep(150)
  }
  proc.kill()
  throw new Error('Failed to connect to headless browser DevTools endpoint')
}

async function waitPageReady(cdp) {
  await cdp.eval(`(async () => {
    await document.fonts.ready
    for (let i = 0; i < 60; i++) {
      const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
        const s = getComputedStyle(img)
        return s.display !== 'none' && s.visibility !== 'hidden'
      })
      const vids = Array.from(document.querySelectorAll('video'))
      const imgsOk = imgs.every((img) => img.complete && img.naturalWidth > 0)
      const vidsOk = vids.every((v) => v.readyState >= 1)
      if (imgsOk && vidsOk) break
      await new Promise((r) => setTimeout(r, 100))
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  })()`)
}

async function blurAll(cdp) {
  await cdp.eval(`(() => {
    window.getSelection()?.removeAllRanges()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })()`)
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildRecipeHtml(recipe, ribsDataUrl) {
  const renderStep = (s) => `
    <div class="step">
      <div class="step-title">${escapeHtml(s.title)}</div>
      <div class="step-body">${escapeHtml(s.body)}</div>
    </div>`

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'HarmonyOS Sans SC';
    src: url('/fonts/HarmonyOS_Sans_SC_Regular.ttf') format('truetype');
    font-weight: 400;
  }
  @font-face {
    font-family: 'HarmonyOS Sans SC';
    src: url('/fonts/HarmonyOS_Sans_SC_Medium.ttf') format('truetype');
    font-weight: 500;
  }
  @font-face {
    font-family: 'HarmonyOS Sans SC';
    src: url('/fonts/HarmonyOS_Sans_SC_Bold.ttf') format('truetype');
    font-weight: 700;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 390px;
    background: #ffffff;
    color: #18181b;
    font-family: 'HarmonyOS Sans SC', sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .page { width: 390px; padding: 14px 22px 24px; background: #ffffff; }
  .status {
    display: flex; align-items: center; justify-content: space-between;
    font-size: 13px; font-weight: 600; color: #18181b; margin-bottom: 18px;
  }
  .status-icons { display: flex; align-items: center; gap: 6px; }
  h1 { font-size: 21px; font-weight: 700; line-height: 1.32; color: #18181b; margin-bottom: 8px; }
  .meta { font-size: 12.5px; color: #71717a; margin-bottom: 16px; }
  .hero { width: 100%; border-radius: 12px; display: block; margin-bottom: 20px; }
  .step { margin-bottom: 18px; }
  .step-title { font-size: 14.5px; font-weight: 700; color: #18181b; margin-bottom: 5px; }
  .step-body { font-size: 14.5px; line-height: 1.65; color: #27272a; }
  .footer {
    margin-top: 18px; padding-top: 14px; border-top: 1px solid #e4e4e7;
    display: flex; align-items: center; justify-content: space-between;
    font-size: 13px; color: #52525b;
  }
  .footer-item { display: flex; align-items: center; gap: 6px; }
</style>
</head>
<body>
  <div class="page" id="recipe-page">
    <div class="status">
      <span>9:41</span>
      <span class="status-icons">
        <svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor">
          <rect x="0" y="7" width="2.6" height="4" rx="0.7"/>
          <rect x="4.2" y="5" width="2.6" height="6" rx="0.7"/>
          <rect x="8.4" y="2.5" width="2.6" height="8.5" rx="0.7"/>
          <rect x="12.6" y="0" width="2.6" height="11" rx="0.7"/>
        </svg>
        <svg width="14" height="11" viewBox="0 0 14 11" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
          <path d="M1 3.5C4.5 0.5 9.5 0.5 13 3.5"/>
          <path d="M3.3 6.2C5.4 4.4 8.6 4.4 10.7 6.2"/>
          <circle cx="7" cy="9.2" r="1.2" fill="currentColor" stroke="none"/>
        </svg>
        <svg width="22" height="11" viewBox="0 0 22 11" fill="none">
          <rect x="0.75" y="1" width="18" height="9" rx="2.2" stroke="currentColor" stroke-width="1.3"/>
          <rect x="2.5" y="2.75" width="14.5" height="5.5" rx="1" fill="currentColor"/>
          <rect x="19.6" y="3.6" width="1.8" height="3.8" rx="0.8" fill="currentColor"/>
        </svg>
      </span>
    </div>
    <h1>${escapeHtml(recipe.title)}</h1>
    <div class="meta">${escapeHtml(recipe.meta)}</div>
    <img class="hero" src="${ribsDataUrl}" />
    <div class="step">
      <div class="step-title">${escapeHtml(recipe.ingredientsTitle)}</div>
      <div class="step-body">${escapeHtml(recipe.ingredientsBody)}</div>
    </div>
    ${recipe.stepsBefore.map(renderStep).join('')}
    ${recipe.stepsHit.map(renderStep).join('')}
    <div class="footer">
      <span class="footer-item">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>
        ${escapeHtml(recipe.likes)}
      </span>
      <span class="footer-item">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
        ${escapeHtml(recipe.favorite)}
      </span>
      <span class="footer-item">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        ${escapeHtml(recipe.comments)}
      </span>
    </div>
  </div>
</body>
</html>`
}

async function generateRecipeAssets(cdp, mediaMap, recipe, ribsDataUrl) {
  // 通过 media.localhost 同源提供菜谱 HTML 与仓库内置 HarmonyOS Sans SC，避免 about:blank 跨域拦截字体
  mediaMap.recipeHtml = { buffer: Buffer.from(buildRecipeHtml(recipe, ribsDataUrl), 'utf8'), mime: 'text/html; charset=utf-8' }
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 2200, deviceScaleFactor: 2, mobile: false })
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

  const loadPromise = cdp.waitForEvent('Page.loadEventFired')
  await cdp.send('Page.navigate', { url: 'http://media.localhost/recipe.html' })
  await loadPromise
  await sleep(300)
  await waitPageReady(cdp)

  const fontLoaded = await cdp.eval(`(async () => {
    await document.fonts.ready
    return document.fonts.check('400 14px "HarmonyOS Sans SC"') && document.fonts.check('700 14px "HarmonyOS Sans SC"')
  })()`)
  if (!fontLoaded) throw new Error('HarmonyOS Sans SC failed to load for recipe screenshot')

  const metrics = await cdp.eval(`(() => {
    const page = document.getElementById('recipe-page').getBoundingClientRect()
    const pageW = Math.round(page.width)
    const pageH = Math.ceil(page.height)
    // 与 crates/rummage-media/src/slice.rs 一致：纵向长图按全宽正方形分段，最后一段底部对齐
    const sliceH = Math.min(pageW, pageH)
    return { pageW, pageH, hitX: 0, hitY: Math.max(0, pageH - sliceH), hitW: pageW, hitH: sliceH }
  })()`)

  const fullShot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: metrics.pageW, height: metrics.pageH, scale: 1 },
  })
  const cropShot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: metrics.hitX, y: metrics.hitY, width: metrics.hitW, height: metrics.hitH, scale: 1 },
  })

  const dpr = 2
  return {
    fullPng: Buffer.from(fullShot.data, 'base64'),
    cropPng: Buffer.from(cropShot.data, 'base64'),
    width: metrics.pageW * dpr,
    height: metrics.pageH * dpr,
    region: {
      x: metrics.hitX * dpr,
      y: metrics.hitY * dpr,
      width: metrics.hitW * dpr,
      height: metrics.hitH * dpr,
    },
  }
}

function buildScenarioData(locale, localeCopy, appVersion, recipeAssets, isMobile) {
  const folders = isMobile ? localeCopy.mbFolders : localeCopy.pcFolders
  const sep = isMobile ? '/' : '\\'
  const join = (dir, name) => `${dir}${sep}${name}`

  const recipeWidth = recipeAssets.width
  const recipeHeight = recipeAssets.height
  const recipeRegion = recipeAssets.region

  const baseHits = {
    recipe: {
      fileId: 1,
      path: join(folders.screenshots, 'Screenshot_20261001_145100.png'),
      name: 'Screenshot_20261001_145100.png',
      kind: 'image',
      size: 628400,
      mtime: Date.UTC(2026, 9, 1, 6, 51),
      cloud: false,
      offline: false,
      missing: false,
      score: 0.72,
      cosine: 0.41,
      z: 3.1,
      matchPct: isMobile ? 73 : 61,
      lowRelevance: false,
      segments: [{ segmentId: 101, locatorJson: '{}', cosine: 0.41 }],
      nameHit: false,
      textSegments: [],
      width: recipeWidth,
      height: recipeHeight,
      snippet: null,
    },
    recipeHitRegion: {
      fileId: 1,
      path: join(folders.screenshots, 'Screenshot_20261001_145100.png'),
      name: 'Screenshot_20261001_145100.png',
      kind: 'image',
      size: 628400,
      mtime: Date.UTC(2026, 9, 1, 6, 51),
      cloud: false,
      offline: false,
      missing: false,
      score: 0.68,
      cosine: 0.39,
      z: 2.8,
      matchPct: 53,
      lowRelevance: false,
      segments: [{ segmentId: 102, locatorJson: JSON.stringify({ region: recipeRegion }), cosine: 0.39 }],
      nameHit: false,
      textSegments: [],
      width: recipeWidth,
      height: recipeHeight,
      snippet: null,
    },
    carrots: {
      fileId: 2,
      path: join(folders.videos, 'VID_20260918_184600.mp4'),
      name: 'VID_20260918_184600.mp4',
      kind: 'video',
      size: 5976883,
      mtime: Date.UTC(2026, 8, 18, 10, 46),
      cloud: false,
      offline: false,
      missing: false,
      score: 0.79,
      cosine: 0.45,
      z: 3.6,
      matchPct: isMobile ? 100 : 68,
      lowRelevance: false,
      segments: [{ segmentId: 201, locatorJson: JSON.stringify({ start_ms: 0, end_ms: 8000 }), cosine: 0.45 }],
      nameHit: false,
      textSegments: [],
      width: 1280,
      height: 720,
      snippet: null,
    },
    eggs: {
      fileId: 3,
      path: join(folders.videos, 'VID_20261006_183700.mp4'),
      name: 'VID_20261006_183700.mp4',
      kind: 'video',
      size: 4613734,
      mtime: Date.UTC(2026, 9, 6, 10, 37),
      cloud: false,
      offline: false,
      missing: false,
      score: 0.76,
      cosine: 0.43,
      z: 3.4,
      matchPct: isMobile ? 98 : 66,
      lowRelevance: false,
      segments: [{ segmentId: 301, locatorJson: JSON.stringify({ start_ms: 0, end_ms: 6000 }), cosine: 0.43 }],
      nameHit: false,
      textSegments: [],
      width: 1280,
      height: 720,
      snippet: null,
    },
    dumplings: {
      fileId: 4,
      path: join(folders.videos, 'VID_20260906_181200.mp4'),
      name: 'VID_20260906_181200.mp4',
      kind: 'video',
      size: 7235174,
      mtime: Date.UTC(2026, 8, 6, 10, 12),
      cloud: false,
      offline: false,
      missing: false,
      score: 0.74,
      cosine: 0.42,
      z: 3.3,
      matchPct: isMobile ? 100 : 63,
      lowRelevance: false,
      segments: [{ segmentId: 401, locatorJson: JSON.stringify({ start_ms: 0, end_ms: 10000 }), cosine: 0.42 }],
      nameHit: false,
      textSegments: [],
      width: 1280,
      height: 720,
      snippet: null,
    },
    kettle: {
      fileId: 5,
      path: join(folders.videos, 'VID_20260924_191500.mp4'),
      name: 'VID_20260924_191500.mp4',
      kind: 'video',
      size: 3879731,
      mtime: Date.UTC(2026, 8, 24, 11, 15),
      cloud: false,
      offline: false,
      missing: false,
      score: 0.62,
      cosine: 0.35,
      z: 2.5,
      matchPct: 50,
      lowRelevance: false,
      segments: [{ segmentId: 501, locatorJson: JSON.stringify({ start_ms: 0, end_ms: 8000 }), cosine: 0.35 }],
      nameHit: false,
      textSegments: [],
      width: 1280,
      height: 720,
      snippet: null,
    },
    doc: {
      fileId: 6,
      path: join(folders.documents, localeCopy.docName),
      name: localeCopy.docName,
      kind: 'document',
      size: Buffer.byteLength(localeCopy.docText, 'utf8'),
      mtime: Date.UTC(2026, 9, 13, 14, 12),
      cloud: false,
      offline: false,
      missing: false,
      score: 0.96,
      cosine: 0.62,
      z: 5.2,
      matchPct: 100,
      lowRelevance: false,
      segments: [{ segmentId: 601, locatorJson: JSON.stringify({ line_start: 1, line_end: 16 }), cosine: 0.62 }],
      nameHit: true,
      textSegments: [601],
      width: null,
      height: null,
      snippet: null,
    },
  }

  const makeWeakHits = (count) => Array.from({ length: count }, (_, idx) => ({
    fileId: 1000 + idx,
    path: join(folders.documents, `note_${idx + 1}.txt`),
    name: `note_${idx + 1}.txt`,
    kind: 'document',
    size: 1240,
    mtime: Date.UTC(2026, 7, 10, 8, 0),
    cloud: false,
    offline: false,
    missing: false,
    score: 0.2,
    cosine: 0.15,
    z: 0.5,
    matchPct: 18,
    lowRelevance: true,
    segments: [],
    nameHit: false,
    textSegments: [],
    width: null,
    height: null,
    snippet: null,
  }))

  const fileDetails = {
    1: {
      fileId: 1,
      path: baseHits.recipe.path,
      name: baseHits.recipe.name,
      ext: 'png',
      kind: 'image',
      cloud: false,
      offline: false,
      missing: false,
      size: baseHits.recipe.size,
      mtime: baseHits.recipe.mtime,
      width: recipeWidth,
      height: recipeHeight,
      status: 'stored',
      job: { stage: 'stored', attempts: 1, lastError: null },
      segments: 3,
      indexedAt: Date.UTC(2026, 9, 22, 17, 48),
      spaces: [{ preprocess: 'v1', backend: 'vulkan' }],
    },
    2: {
      fileId: 2,
      path: baseHits.carrots.path,
      name: baseHits.carrots.name,
      ext: 'mp4',
      kind: 'video',
      cloud: false,
      offline: false,
      missing: false,
      size: baseHits.carrots.size,
      mtime: baseHits.carrots.mtime,
      width: 1280,
      height: 720,
      status: 'stored',
      job: { stage: 'stored', attempts: 1, lastError: null },
      segments: 4,
      indexedAt: Date.UTC(2026, 9, 22, 17, 48),
      spaces: [{ preprocess: 'v1', backend: 'vulkan' }],
    },
    6: {
      fileId: 6,
      path: baseHits.doc.path,
      name: baseHits.doc.name,
      ext: 'txt',
      kind: 'document',
      cloud: false,
      offline: false,
      missing: false,
      size: baseHits.doc.size,
      mtime: baseHits.doc.mtime,
      width: null,
      height: null,
      status: 'stored',
      job: { stage: 'stored', attempts: 1, lastError: null },
      segments: 1,
      indexedAt: Date.UTC(2026, 9, 22, 18, 4),
      spaces: [{ preprocess: 'v1', backend: 'litert' }],
    },
  }

  const roots = [
    { id: 1, path: folders.screenshots, offline: false, missing: false, files: 18, excludes: [], skipNomedia: true, scanning: false },
    { id: 2, path: folders.videos, offline: false, missing: false, files: 12, excludes: [], skipNomedia: true, scanning: false },
    { id: 3, path: folders.documents, offline: false, missing: false, files: 34, excludes: [], skipNomedia: true, scanning: false },
  ]

  const setupStatus = {
    onboarded: true,
    step: 5,
    model: { name: 'embeddinggemma-300m-Q8_0.gguf', bytes: 325058560, ready: true, partialBytes: 0, verified: true, url: 'https://huggingface.co' },
    mmproj: { name: 'mmproj-Q8_0.gguf', bytes: 581959680, ready: true, partialBytes: 0, verified: true, url: 'https://huggingface.co' },
    npu: null,
    npuChip: null,
    tokenizerUrl: null,
    task: null,
    selftest: {
      running: false,
      preferred: 'auto',
      preferredError: null,
      devices: [
        {
          id: 'cpu',
          gpu: false,
          pciId: null,
          name: '12th Gen Intel(R) Core(TM) i7-12700H',
          status: 'passed',
          reason: null,
          textMs: 692,
          imageMs: 4900,
          audioMs: 846,
          videoMs: 3500,
          speed: { textMs: 692, imageMs: 4900, audioMs: 846, videoMs: 3500, params: {} },
          state: null,
        },
        {
          id: 'gpu:0000:01:00.0',
          gpu: true,
          pciId: '0000:01:00.0',
          name: 'NVIDIA GeForce RTX 4080 SUPER',
          status: 'passed',
          reason: null,
          textMs: 17,
          imageMs: 60,
          audioMs: 31,
          videoMs: 68,
          speed: { textMs: 17, imageMs: 60, audioMs: 31, videoMs: 68, params: {} },
          state: 'usable',
        },
        {
          id: 'gpu:0000:00:02.0',
          gpu: true,
          pciId: '0000:00:02.0',
          name: 'Intel(R) Iris(R) Xe Graphics',
          status: 'passed',
          reason: null,
          textMs: 243,
          imageMs: 1900,
          audioMs: 360,
          videoMs: 1400,
          speed: { textMs: 243, imageMs: 1900, audioMs: 360, videoMs: 1400, params: {} },
          state: 'usable',
        },
      ],
      selected: 1,
      error: null,
      stale: false,
      auto: false,
      failed: null,
      gpusOff: false,
      blocked: [],
    },
    proxy: { mode: 'system', url: '' },
  }

  return {
    locale,
    appVersion,
    roots,
    setupStatus,
    fileDetails,
    segmentPreviews: {
      601: {
        fileId: 6,
        locatorJson: JSON.stringify({ line_start: 1, line_end: 16 }),
        text: localeCopy.docText,
        before: null,
        after: null,
      },
    },
    queries: {
      [localeCopy.cookingQuery]: {
        hits: isMobile
          ? [baseHits.recipe, baseHits.dumplings, baseHits.carrots, baseHits.eggs, baseHits.kettle, ...makeWeakHits(43)]
          : [baseHits.recipe, baseHits.carrots, baseHits.eggs, baseHits.dumplings, ...makeWeakHits(44)],
        tookMs: 42,
        partial: false,
        semanticUnavailable: false,
        unavailable: null,
      },
      [localeCopy.longQuery]: {
        hits: [baseHits.recipeHitRegion, ...makeWeakHits(47)],
        tookMs: 36,
        partial: false,
        semanticUnavailable: false,
        unavailable: null,
      },
      [localeCopy.docQuery]: {
        hits: [baseHits.doc],
        tookMs: 18,
        partial: false,
        semanticUnavailable: false,
        unavailable: null,
      },
    },
  }
}

function buildMockInitScript(scenario) {
  const serialized = JSON.stringify(scenario)
  return `(() => {
    const S = ${serialized}
    const appearance = { language: S.locale, uiFont: 'builtin', uiFontName: '', monoFont: 'builtin', monoFontName: '' }
    localStorage.setItem('rummage.appearance', JSON.stringify(appearance))
    localStorage.removeItem('rummage.languagePending')
    localStorage.setItem('rummage.releaseCache', JSON.stringify({
      fetchedAt: Date.now(),
      pages: 1,
      hasMore: false,
      releases: [{ tag: 'v' + S.appVersion, version: S.appVersion, body: '', publishedAt: '2026-10-23T00:00:00Z', url: 'https://github.com/CookSleep/Rummage/releases' }],
    }))

    const listeners = new Map()
    let nextCallbackId = 1

    const indexStatus = {
      total: 64,
      done: 64,
      failed: 0,
      pending: 0,
      state: 'idle',
      paused: null,
      slow: false,
      byKind: {
        image: { total: 18, done: 18, failed: 0, pending: 0 },
        video: { total: 12, done: 12, failed: 0, pending: 0 },
        document: { total: 34, done: 34, failed: 0, pending: 0 },
      },
      backend: 'NVIDIA GeForce RTX 4080 SUPER',
      error: null,
      etaS: null,
      rebuild: null,
      round: null,
    }

    const params = {
      index_documents: true,
      index_images: true,
      index_audio: true,
      index_video: true,
      min_z: 1.0,
      image_tokens: 280,
      video_preset: 1,
      chunk_tokens: 256,
    }

    window.isTauri = true
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener(event, id) {
        listeners.get(event)?.delete(id)
      },
    }

    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: 'main' },
        currentWebview: { label: 'main', windowLabel: 'main' },
        windows: [{ label: 'main' }],
        webviews: [{ label: 'main', windowLabel: 'main' }],
      },
      transformCallback(callback) {
        const id = nextCallbackId++
        window['__' + id] = callback
        return id
      },
      unregisterCallback(id) {
        delete window['__' + id]
      },
      convertFileSrc(filePath, protocol = 'asset') {
        return 'http://' + protocol + '.localhost/' + encodeURIComponent(filePath)
      },
      async invoke(cmd, args = {}) {
        switch (cmd) {
          case 'plugin:event|listen': {
            const id = nextCallbackId++
            if (!listeners.has(args.event)) listeners.set(args.event, new Set())
            listeners.get(args.event).add(id)
            return id
          }
          case 'plugin:event|unlisten':
          case 'plugin:log|log':
            return null
          case 'plugin:app|version':
            return S.appVersion
          case 'plugin:window|is_maximized':
            return false
          case 'plugin:window|show':
          case 'plugin:window|minimize':
          case 'plugin:window|toggle_maximize':
          case 'plugin:window|close':
          case 'plugin:window|start_dragging':
          case 'set_ui_language':
          case 'close_ack':
          case 'set_folder_filter':
          case 'save_history':
            return null
          case 'core_status':
            return 'running'
          case 'setup_status':
            return S.setupStatus
          case 'index_status':
            return indexStatus
          case 'get_appearance':
            return appearance
          case 'get_params':
            return params
          case 'param_defs':
            return []
          case 'list_roots':
            return S.roots
          case 'get_folder_filter':
            return { custom: false, entries: [] }
          case 'get_history':
            return []
          case 'get_notices':
            return []
          case 'data_dir_notices':
            return []
          case 'db_status':
            return { error: null, rebuildable: false }
          case 'storage_access':
            return true
          case 'battery_unrestricted':
            return true
          case 'safe_area':
            return { top: 0, right: 0, bottom: 0, left: 0 }
          case 'update_ready':
            return null
          case 'fetch_releases':
            return JSON.stringify([{ tag_name: 'v' + S.appVersion, body: '', published_at: '2026-10-23T00:00:00Z', html_url: 'https://github.com/CookSleep/Rummage/releases' }])
          case 'search': {
            const q = String(args.text || args.query || '').trim()
            return S.queries[q] || { hits: [], tookMs: 5, partial: false, semanticUnavailable: false, unavailable: null }
          }
          case 'file_details':
            return S.fileDetails[args.fileId] || null
          case 'can_open_at':
            return args.fileId === 2
          case 'segment_text':
            return S.segmentPreviews[args.segmentId] || null
          default:
            return null
        }
      },
    }
  })()`
}

function attachMediaInterceptor(cdp, mediaMap) {
  return cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
    try {
      const url = new URL(request.url)
      const pathname = url.pathname
      let entry = null
      if (pathname === '/recipe.html') entry = mediaMap.recipeHtml
      else if (pathname === '/fonts/HarmonyOS_Sans_SC_Regular.ttf') entry = mediaMap.fontRegular
      else if (pathname === '/fonts/HarmonyOS_Sans_SC_Medium.ttf') entry = mediaMap.fontMedium
      else if (pathname === '/fonts/HarmonyOS_Sans_SC_Bold.ttf') entry = mediaMap.fontBold
      else if (pathname === '/image/1' || pathname === '/thumb/1') entry = mediaMap.recipeFull
      else if (pathname === '/crop/102') entry = mediaMap.recipeCrop
      else if (pathname.startsWith('/frame/2/') || pathname === '/thumb/2') entry = mediaMap.carrotsJpg
      else if (pathname.startsWith('/frame/3/') || pathname === '/thumb/3') entry = mediaMap.eggsJpg
      else if (pathname.startsWith('/frame/4/') || pathname === '/thumb/4') entry = mediaMap.dumplingsJpg
      else if (pathname.startsWith('/frame/5/') || pathname === '/thumb/5') entry = mediaMap.kettleJpg
      else if (pathname === '/play/2') entry = mediaMap.carrotsWebm

      if (!entry) {
        await cdp.send('Fetch.fulfillRequest', { requestId, responseCode: 404, responseHeaders: [], body: '' })
        return
      }

      const buf = entry.buffer
      const rangeHeader = Object.entries(request.headers || {}).find(([k]) => k.toLowerCase() === 'range')?.[1]
      if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
        const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-')
        const start = startStr ? Number.parseInt(startStr, 10) : 0
        const end = endStr ? Math.min(Number.parseInt(endStr, 10), buf.length - 1) : buf.length - 1
        const slice = buf.subarray(start, end + 1)
        await cdp.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 206,
          responseHeaders: [
            { name: 'Content-Type', value: entry.mime },
            { name: 'Accept-Ranges', value: 'bytes' },
            { name: 'Content-Range', value: `bytes ${start}-${end}/${buf.length}` },
            { name: 'Content-Length', value: String(slice.length) },
            { name: 'Access-Control-Allow-Origin', value: '*' },
          ],
          body: slice.toString('base64'),
        })
        return
      }

      await cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: entry.mime },
          { name: 'Accept-Ranges', value: 'bytes' },
          { name: 'Content-Length', value: String(buf.length) },
          { name: 'Access-Control-Allow-Origin', value: '*' },
        ],
        body: buf.toString('base64'),
      })
    } catch {
      try { await cdp.send('Fetch.failRequest', { requestId, errorReason: 'Failed' }) } catch {}
    }
  })
}

async function submitSearch(cdp, query) {
  await cdp.eval(`(() => {
    const input = document.querySelector('input[type="text"], input:not([type])')
    if (!input) throw new Error('Search input not found')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, ${JSON.stringify(query)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }))
  })()`)
  await sleep(650)
  await waitPageReady(cdp)
}

async function captureLocale({ locale, localeCopy, appVersion, appUrl, browserPath, debugPort, tempDir, fixtures }) {
  const suffix = localeCopy.suffix
  const profileDir = path.join(tempDir, `profile-${locale}`)
  console.log(`\n=== Capturing ${locale} ===`)
  const { proc, wsUrl } = await launchBrowser(browserPath, debugPort, profileDir)
  const cdp = new CDPClient(wsUrl)

  try {
    await cdp.connect()
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')

    const mediaMap = {
      recipeHtml: null,
      recipeFull: null,
      recipeCrop: null,
      fontRegular: { buffer: fixtures.fontRegular, mime: 'font/ttf' },
      fontMedium: { buffer: fixtures.fontMedium, mime: 'font/ttf' },
      fontBold: { buffer: fixtures.fontBold, mime: 'font/ttf' },
      carrotsJpg: { buffer: fixtures.carrotsJpg, mime: 'image/jpeg' },
      eggsJpg: { buffer: fixtures.eggsJpg, mime: 'image/jpeg' },
      dumplingsJpg: { buffer: fixtures.dumplingsJpg, mime: 'image/jpeg' },
      kettleJpg: { buffer: fixtures.kettleJpg, mime: 'image/jpeg' },
      carrotsWebm: { buffer: fixtures.carrotsWebm, mime: 'video/webm' },
    }

    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'http://media.localhost/*' }] })
    attachMediaInterceptor(cdp, mediaMap)

    // 1. 渲染当前语言的红烧排骨长截图及按 Rummage 真实切片几何计算的末段正方形区域
    const recipeAssets = await generateRecipeAssets(cdp, mediaMap, localeCopy.recipe, fixtures.ribsDataUrl)
    mediaMap.recipeFull = { buffer: recipeAssets.fullPng, mime: 'image/png' }
    mediaMap.recipeCrop = { buffer: recipeAssets.cropPng, mime: 'image/png' }

    // 2. 桌面端（Windows 1280x684 @ 2x, 深色模式）
    const pcScenario = buildScenarioData(locale, localeCopy, appVersion, recipeAssets, false)
    const pcScript = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: buildMockInitScript(pcScenario) })

    await cdp.send('Emulation.setDeviceMetricsOverride', DESKTOP_VIEWPORT)
    await cdp.send('Emulation.setUserAgentOverride', { userAgent: DESKTOP_UA, platform: 'Win32', acceptLanguage: localeCopy.acceptLanguage })
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })

    let loadPromise = cdp.waitForEvent('Page.loadEventFired')
    await cdp.send('Page.navigate', { url: appUrl })
    await loadPromise
    await sleep(600)
    await waitPageReady(cdp)
    await blurAll(cdp)
    await sleep(200)

    // example_pc_1: 桌面端主界面
    await cdp.screenshotJpeg(path.join(OUT_DIR, `example_pc_1${suffix}`))

    // example_pc_2: 桌面端搜索结果与视频详情
    await submitSearch(cdp, localeCopy.cookingQuery)
    await cdp.eval(`(() => {
      const target = Array.from(document.querySelectorAll('[role="option"]')).find((el) => el.textContent?.includes('VID_20260918_184600.mp4'))
      if (!target) throw new Error('Carrots video card not found')
      target.click()
    })()`)
    await sleep(600)
    await cdp.eval(`(async () => {
      const v = document.querySelector('video')
      if (!v) return
      v.muted = true
      v.preload = 'auto'
      try {
        await v.play()
        await new Promise((r) => setTimeout(r, 150))
        v.pause()
        v.currentTime = 0
        await new Promise((resolve) => {
          v.addEventListener('seeked', resolve, { once: true })
          setTimeout(resolve, 600)
        })
      } catch {}
      v.muted = false
      await new Promise((r) => setTimeout(r, 350))
    })()`)
    await waitPageReady(cdp)
    await blurAll(cdp)
    await cdp.screenshotJpeg(path.join(OUT_DIR, `example_pc_2${suffix}`))

    // example_pc_3: 长截图命中区域
    await submitSearch(cdp, localeCopy.longQuery)
    await cdp.eval(`(() => {
      const target = Array.from(document.querySelectorAll('[role="option"]')).find((el) => el.textContent?.includes('Screenshot_20261001_145100.png'))
      if (!target) throw new Error('Long screenshot card not found')
      target.click()
    })()`)
    await sleep(850)
    await waitPageReady(cdp)
    await blurAll(cdp)
    await cdp.screenshotJpeg(path.join(OUT_DIR, `example_pc_3${suffix}`))

    // example_pc_4: 设备检测页（从主界面打开设置 → 设备）
    loadPromise = cdp.waitForEvent('Page.loadEventFired')
    await cdp.send('Page.reload', { ignoreCache: true })
    await loadPromise
    await sleep(500)
    await waitPageReady(cdp)
    await cdp.eval(`(() => {
      const settingsBtn = Array.from(document.querySelectorAll('button')).find((b) => b.querySelector('svg') && b.getBoundingClientRect().left > 1200 && b.getBoundingClientRect().top > 30 && b.getBoundingClientRect().top < 120)
      const gear = settingsBtn || document.querySelector('button[aria-label]')
      if (!gear) throw new Error('Settings button not found')
      gear.click()
    })()`)
    await sleep(450)
    await cdp.eval(`(() => {
      const navBtns = Array.from(document.querySelectorAll('nav button, aside button'))
      const deviceBtn = navBtns[4]
      if (!deviceBtn) throw new Error('Device tab button not found')
      deviceBtn.click()
    })()`)
    await sleep(500)
    await waitPageReady(cdp)
    await blurAll(cdp)
    await cdp.screenshotJpeg(path.join(OUT_DIR, `example_pc_4${suffix}`))

    // 3. 移动端（Android 390x812 @ 3x, 深色模式）
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: pcScript.identifier })
    const mbScenario = buildScenarioData(locale, localeCopy, appVersion, recipeAssets, true)
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: buildMockInitScript(mbScenario) })

    await cdp.send('Emulation.setDeviceMetricsOverride', MOBILE_VIEWPORT)
    await cdp.send('Emulation.setUserAgentOverride', { userAgent: MOBILE_UA, platform: 'Android', acceptLanguage: localeCopy.acceptLanguage })
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

    loadPromise = cdp.waitForEvent('Page.loadEventFired')
    await cdp.send('Page.navigate', { url: `${appUrl}?mobile=1` })
    await loadPromise
    await sleep(600)
    await waitPageReady(cdp)

    // example_mb_1: Android 搜索结果
    await submitSearch(cdp, localeCopy.cookingQuery)
    await sleep(400)
    await waitPageReady(cdp)
    await blurAll(cdp)
    await cdp.screenshotJpeg(path.join(OUT_DIR, `example_mb_1${suffix}`))

    // example_mb_2: Android 文档详情
    await submitSearch(cdp, localeCopy.docQuery)
    await cdp.eval(`(() => {
      const target = Array.from(document.querySelectorAll('[role="option"]')).find((el) => el.textContent?.includes(${JSON.stringify(localeCopy.docName)}))
      if (!target) throw new Error('Document card not found')
      target.click()
    })()`)
    await sleep(700)
    await waitPageReady(cdp)
    await blurAll(cdp)
    await cdp.screenshotJpeg(path.join(OUT_DIR, `example_mb_2${suffix}`))
  } finally {
    cdp.close()
    try { proc.kill() } catch {}
    await sleep(300)
    removeDirSafe(profileDir)
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const copy = JSON.parse(fs.readFileSync(COPY_FILE, 'utf8'))
  const pkg = JSON.parse(fs.readFileSync(PKG_FILE, 'utf8'))
  const browserPath = findBrowser(args.browser)
  const locales = args.locale === 'all' ? VALID_LOCALES : [args.locale]

  const fixtures = {
    ribsDataUrl: `data:image/jpeg;base64,${fs.readFileSync(path.join(FIXTURE_DIR, 'ribs_photo.jpg')).toString('base64')}`,
    fontRegular: fs.readFileSync(path.join(REPO_ROOT, 'fonts', 'HarmonyOS_Sans_SC_Regular.ttf')),
    fontMedium: fs.readFileSync(path.join(REPO_ROOT, 'fonts', 'HarmonyOS_Sans_SC_Medium.ttf')),
    fontBold: fs.readFileSync(path.join(REPO_ROOT, 'fonts', 'HarmonyOS_Sans_SC_Bold.ttf')),
    carrotsJpg: fs.readFileSync(path.join(FIXTURE_DIR, 'vid_carrots.jpg')),
    eggsJpg: fs.readFileSync(path.join(FIXTURE_DIR, 'vid_eggs.jpg')),
    dumplingsJpg: fs.readFileSync(path.join(FIXTURE_DIR, 'vid_dumplings.jpg')),
    kettleJpg: fs.readFileSync(path.join(FIXTURE_DIR, 'vid_kettle.jpg')),
    carrotsWebm: fs.readFileSync(path.join(FIXTURE_DIR, 'vid_carrots.webm')),
  }

  fs.mkdirSync(OUT_DIR, { recursive: true })
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rummage-screenshots-'))

  let viteProc = null
  try {
    let appUrl = args.url
    if (!appUrl) {
      const started = await startViteServer()
      viteProc = started.proc
      appUrl = started.url
    }

    for (let i = 0; i < locales.length; i++) {
      const locale = locales[i]
      await captureLocale({
        locale,
        localeCopy: copy.locales[locale],
        appVersion: pkg.version,
        appUrl,
        browserPath,
        debugPort: 9260 + i,
        tempDir,
        fixtures,
      })
    }
  } finally {
    try { viteProc?.kill() } catch {}
    await sleep(300)
    removeDirSafe(tempDir)
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
