import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { attachVisual } from '@gio99c/axloop/visual'

let browser
before(async () => { browser = await chromium.launch({ channel: process.env.AXLOOP_CHANNEL }) })
after(async () => { await browser?.close() })

async function fixture(t, html) {
  const context = await browser.newContext({ viewport: { width: 480, height: 300 } })
  const page = await context.newPage()
  await page.setContent(html)
  const session = await attachVisual(page)
  t.after(async () => { await session.close(); await context.close() })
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

test('clips old and new locations, skips idle screenshots and recovers after capture failure', async t => {
  const { page, session } = await fixture(t, `<!doctype html>
    <div style="position:absolute;left:8px;top:31px;width:27px;height:20px;background:green"></div>`)
  const mirror = browser.contexts().find(c => c !== page.context()).pages()[0]
  const screenshot = mirror.screenshot.bind(mirror)
  const clips = []
  mirror.screenshot = async opts => { clips.push(opts.clip); return screenshot(opts) }
  const composed = PNG.sync.read((await session.observe()).png)
  assert.equal((await session.observe()).captured, null)
  assert.equal(clips.length, 1)
  await page.locator('div').evaluate(el => { el.style.left = '287px' })
  const { rect, captured, png } = await session.observe()
  assert.deepEqual(captured, clips[1])
  assert.ok(captured.width < composed.width && captured.height < composed.height)
  assert.ok(rect.x === 0 && rect.x + rect.width >= 314)
  PNG.bitblt(PNG.sync.read(png), composed, 0, 0, rect.width, rect.height, rect.x, rect.y)
  assert.ok(composed.data.equals(PNG.sync.read(await screenshot()).data))
  mirror.screenshot = async () => { throw Error('Capture interrupted') }
  await page.locator('div').evaluate(el => { el.style.background = 'pink' })
  await assert.rejects(session.observe(), /Capture interrupted/)
  mirror.screenshot = screenshot
  const recovery = await session.observe()
  assert.equal(recovery.kind, 'full')
  assert.ok(PNG.sync.read(recovery.png).data.equals(PNG.sync.read(await screenshot()).data))
})

test('includes siblings shifted by reflow and refreshes on global CSS changes', async t => {
  const { page, session } = await fixture(t, `<!doctype html>
    <style>div{background:green;width:50px;height:15px}</style>
    <div></div><div style="margin-left:260px"></div>`)
  const composed = PNG.sync.read((await session.observe()).png)
  await page.locator('div').first().evaluate(el => { el.style.height = '58px' })
  const { rect, png, kind } = await session.observe()
  assert.equal(kind, 'patch')
  PNG.bitblt(PNG.sync.read(png), composed, 0, 0, rect.width, rect.height, rect.x, rect.y)
  assert.ok(composed.data.equals(PNG.sync.read(await page.screenshot()).data))
  await page.evaluate(() => { document.querySelector('style').textContent = 'body{background:navy}' })
  const full = await session.observe()
  assert.equal(full.kind, 'full')
  assert.ok(PNG.sync.read(full.png).data.equals(PNG.sync.read(await page.screenshot()).data))
})

test('falls back for distant CSS effects and scrolling', async t => {
  const { page, session } = await fixture(t, `<!doctype html><style>
    body{height:960px}p{margin-top:190px}button.on + p{color:red}
    </style><button>Click</button><p>Changes here</p>`)
  await session.observe()
  await page.locator('button').evaluate(el => { el.className = 'on' })
  assert.equal((await session.observe()).kind, 'full')
  await page.evaluate(() => new Promise(resolve => {
    window.addEventListener('scroll', () => resolve(), { once: true })
    window.scrollBy(0, 150)
  }))
  const scrolled = await session.observe()
  assert.equal(scrolled.kind, 'full')
  assert.ok(PNG.sync.read(scrolled.png).data.equals(PNG.sync.read(await page.screenshot()).data))
})

test('temporary document annotations do not invalidate the entire viewport', async t => {
  const { page, session } = await fixture(t, '<main><span>ready</span></main>')
  await session.observe()
  await page.evaluate(async () => {
    document.body.setAttribute('aria-description', 'temporary')
    await new Promise(resolve => setTimeout(resolve, 0))
    document.body.removeAttribute('aria-description')
    document.querySelector('span').style.color = 'red'
  })
  const next = await session.observe()
  assert.equal(next.kind, 'patch')
  assert.ok(next.captured.width < 160)
})

test('navigation and tab changes start new images and release old mirrors', async t => {
  const { page, session } = await fixture(t, '<b>First</b>')
  await session.observe()
  await page.goto('data:text/html,<p>Second</p>')
  const second = await session.observe()
  assert.equal(second.kind, 'full')
  assert.equal(second.snapshots, 1)
  assert.ok(PNG.sync.read(second.png).data.equals(PNG.sync.read(await page.screenshot()).data))
  const tab = await page.context().newPage()
  await tab.setContent('<p>Separate tab</p>')
  const [third, idle] = await Promise.all([session.observe({ page: tab }), session.observe()])
  assert.equal(third.sequence, 3)
  assert.equal(third.kind, 'full')
  assert.equal(idle.kind, 'unchanged')
  assert.ok(PNG.sync.read(third.png).data.equals(PNG.sync.read(await tab.screenshot()).data))
  await tab.close()
  const back = await session.observe({ page })
  assert.equal(back.sequence, 5)
  assert.equal(back.kind, 'full')
  assert.equal(browser.contexts().length, 2)
  await session.close()
  assert.equal(browser.contexts().length, 1)
})
