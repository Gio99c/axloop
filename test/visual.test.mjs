import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { attachVisual } from '@gio99c/axloop/visual'

let browser
before(async () => { browser = await chromium.launch({ channel: process.env.AXLOOP_CHANNEL }) })
after(async () => { await browser?.close() })

async function fixture(t, html) {
  const page = await browser.newPage({ viewport: { width: 480, height: 300 } })
  await page.setContent(html)
  const session = await attachVisual(page)
  t.after(async () => { await session.close(); await page.close() })
  return { page, session }
}

test('replay plus a single incremental patch produces the live pixels', async t => {
  const { page, session } = await fixture(t, `
    <style>body{background:#edeefa}div{position:absolute;left:260px;top:147px;
      width:51px;height:24px;background:#48659b}</style>
    <div onclick="this.style.background='#6ab567'"></div>
  `)
  const first = await session.observe()
  assert.equal(first.kind, 'full')
  assert.equal(first.snapshots, 1)
  const composed = PNG.sync.read(first.png)
  assert.ok(composed.data.equals(PNG.sync.read(await page.screenshot()).data))
  await page.mouse.click(272, 152)
  const update = await session.observe()
  assert.equal(update.kind, 'patch')
  assert.equal(update.snapshots, 0)
  assert.deepEqual(update.rect, { x: 244, y: 131, width: 83, height: 56 })
  const { width, height, x, y } = update.rect
  PNG.bitblt(PNG.sync.read(update.png), composed, 0, 0, width, height, x, y)
  assert.ok(composed.data.equals(PNG.sync.read(await page.screenshot()).data))
  const idle = await session.observe()
  assert.equal(idle.kind, 'unchanged')
  assert.equal(idle.png, null)
  const refreshed = await session.observe({ full: true })
  assert.equal(refreshed.kind, 'full')
  assert.equal(refreshed.snapshots, 0)
  assert.ok(composed.data.equals(PNG.sync.read(refreshed.png).data))
})

test('applies input and subtree changes without reading pixels from the live page', async t => {
  const { page, session } = await fixture(t, '<input><main></main>')
  page.screenshot = () => { throw Error('Read from source') }
  const first = await session.observe()
  await page.locator('input').fill('Amsterdam')
  await page.locator('input').blur()
  const input = await session.observe()
  assert.equal(input.kind, 'patch')
  assert.equal(input.snapshots, 0)
  await page.locator('main').evaluate(el => { el.innerHTML = '<strong>Ready!</strong>' })
  const added = await session.observe()
  assert.equal(added.kind, 'patch')
  await page.locator('main').evaluate(el => { el.replaceChildren() })
  const removed = await session.observe()
  assert.equal(removed.kind, 'patch')
  assert.equal(removed.snapshots, 0)
  assert.equal(removed.sequence, first.sequence + 3)
})

test('serializes overlapping reads, refreshes the fifth update and releases the mirror', async t => {
  const { page, session } = await fixture(t, '<header>News</header>')
  const reads = await Promise.all(Array.from({ length: 6 }, () => session.observe()))
  assert.deepEqual(reads.map(r => r.sequence), [1, 2, 3, 4, 5, 6])
  assert.equal(reads[5].kind, 'full')
  await page.setViewportSize({ width: 320, height: 240 })
  await assert.rejects(session.observe(), /Viewport changed/)
  await session.close()
  await assert.rejects(session.observe(), /closed/)
  assert.equal(browser.contexts().length, 1)
})

test('replay stays sandboxed and does not run recorded scripts', async t => {
  const { page, session } = await fixture(t, '<div>1</div><script>document.body.dataset.ran="true"</script>')
  await session.observe()
  const mirror = browser.contexts().find(c => c !== page.context()).pages()[0]
  assert.equal(await mirror.locator('iframe').getAttribute('sandbox'), 'allow-same-origin')
  assert.equal(await mirror.frames()[1].evaluate(() => document.scripts.length), 0)
  await page.goto('data:text/html,second')
  await session.close()
})
