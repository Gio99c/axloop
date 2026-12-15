// Measure observe() only. The optional module is a previous build of visual.js.
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { attachVisual } from '@gio99c/axloop/visual'

const baseline = process.argv[2] && (await import(pathToFileURL(resolve(process.argv[2])))).attachVisual
const browser = await chromium.launch({ channel: process.env.AXLOOP_CHANNEL })
const viewport = { width: 1280, height: 720 }
const fullArea = viewport.width * viewport.height
const results = new Map()

async function measure(label, attach) {
  const page = await browser.newPage({ viewport })
  await page.setContent(`<!doctype html><style>
    body { font:18px Arial; display:grid; grid-template-columns:repeat(10,1fr); gap:8px }
    div { padding:10px; background:#eceef1 }
  </style>` + Array.from({length: 120}, (_, i) => '<div>Item ' + i + '</div>').join(''))
  const view = await attach(page)
  try {
    const cache = PNG.sync.read((await view.observe()).png)
    for (let i = 1; i <= 10; i++) {
      if (i % 5 !== 4) {
        await page.evaluate(i => {
          document.querySelectorAll('div')[i * 9].style.background = '#7bbda8'
        }, i)
      }
      const start = performance.now()
      const update = await view.observe()
      const ms = performance.now() - start
      const { captured, rect, png } = update
      if (png) PNG.bitblt(PNG.sync.read(png), cache, 0, 0, rect.width, rect.height, rect.x, rect.y)
      const live = PNG.sync.read(await page.screenshot())
      assert.ok(live.data.equals(cache.data), 'Composed pixels diverged on turn ' + i)
      const pixels = captured === undefined ? fullArea : captured ? captured.width * captured.height : 0
      const group = results.get(label) ?? []
      group.push({ ms, pixels, kind: update.kind })
      results.set(label, group)
    }
  } finally {
    await view.close()
    await page.close()
  }
}

try {
  console.log(browser.version(), viewport)
  for (let i = 0; i < 4; i++) {
    if (baseline && i % 2 === 0) await measure('baseline', baseline)
    await measure('regions', attachVisual)
    if (baseline && i % 2 === 1) await measure('baseline', baseline)
  }
  for (const [label, rows] of results) {
    const mean = values => (values.reduce((sum, r) => sum + r.ms, 0) / values.length).toFixed(2)
    const area = rows.reduce((sum, r) => sum + r.pixels, 0) / (rows.length * fullArea)
    console.log(label, rows.length, 'updates, mean ms', mean(rows), 'captured', (area*100).toFixed(1)+'%')
    for (const kind of ['patch', 'unchanged', 'full']) {
      const group = rows.filter(r => r.kind === kind)
      console.log(kind, group.length, 'mean ms', mean(group))
    }
  }
} finally {
  await browser.close()
}
