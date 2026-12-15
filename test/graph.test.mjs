import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { attach } from '@gio99c/axloop'

let browser
before(async () => { browser = await chromium.launch({ channel: process.env.AXLOOP_CHANNEL }) })
after(async () => { await browser?.close() })

async function fixture(t, html) {
  const page = await browser.newPage()
  t.after(() => page.close())
  await page.setContent(html)
  const ui = await attach(page)
  return { page, ui }
}

// Recompute every element as an oracle, preserving IDs to check edges and removals too.
async function assertConverged(ui) {
  const { added, updated, removed } = await ui.sync({ full: true })
  assert.deepEqual({ added, updated, removed }, { added: [], updated: [], removed: [] })
}

test('scopes identical controls to their semantic parent and ignores hidden buttons', async t => {
  const { page, ui } = await fixture(t, `
    <section aria-label="One"><button>Go</button></section>
    <section aria-label="Two"><div><button onclick="this.textContent='Done'">Go</button></div></section>
    <button hidden>Go</button><button style="display:none">Go</button>
    <div aria-hidden="true"><button>Go</button></div>`)
  assert.throws(() => ui.one({ name: 'Go' }), /got 2/)
  const region = ui.one({ role: 'region', name: 'Two' })
  const target = ui.one({ within: region, role: 'button', name: /^go$/i })
  assert.equal(target.parent, region.id)
  const patch = await ui.click(target)
  assert.deepEqual(patch.updated.map(n => n.id), [target.id])
  assert.equal(ui.get(target.id).name, 'Done')
  assert.equal(await page.locator('button').first().textContent(), 'Go')
  await assertConverged(ui)
})

test('localized mutation does not rescan 300 siblings', async t => {
  const { page, ui } = await fixture(t, '<button>Keep</button>'.repeat(300))
  assert.equal((await ui.sync()).visited, 0)
  const keep = ui.query()[1]
  await page.evaluate(() => { document.querySelector('button').textContent = 'New' })
  const delta = await ui.sync()
  assert.ok(delta.visited <= 4, JSON.stringify(delta))
  assert.equal(delta.updated.length, 1)
  assert.equal(ui.query({ name: /Keep/g }).length, 299)
  assert.equal(ui.query()[1], keep)
  await assertConverged(ui)
})

test('adding, moving, hiding and removing controls preserves live identities', async t => {
  const { page, ui } = await fixture(t, '<nav></nav><main></main>')
  await page.evaluate(() => { document.querySelector('nav').innerHTML = '<div><a href="/">Shop</a></div>' })
  const { added: [link] } = await ui.sync()
  assert.equal(link.role, 'link')
  await page.evaluate(() => document.querySelector('main').append(document.querySelector('nav div')))
  const move = await ui.sync()
  assert.equal(move.updated[0].id, link.id)
  assert.equal(move.updated[0].parent, ui.one({ role: 'main' }).id)
  await page.evaluate(() => { document.querySelector('div').hidden = true })
  assert.deepEqual((await ui.sync()).removed, [link.id])
  await page.evaluate(() => { document.querySelector('div').hidden = false })
  assert.equal((await ui.sync()).added[0].id, link.id)
  await page.evaluate(() => document.querySelector('div').remove())
  assert.deepEqual((await ui.sync()).removed, [link.id])
  await assertConverged(ui)
})

test('updates external names and aria-controls edges when targets change', async t => {
  const { page, ui } = await fixture(t, `
    <span id="label">Show</span><button aria-labelledby="label" aria-controls="panel"></button>
    <section id="panel" hidden>Body</section>`)
  const trigger = ui.one({ name: 'Show' })
  assert.deepEqual(trigger.controls, [])
  await page.evaluate(() => {
    document.getElementById('label').firstChild.data = 'Hide'
    document.getElementById('panel').hidden = false
  })
  await ui.sync()
  const changed = ui.get(trigger.id)
  assert.equal(changed.name, 'Hide')
  assert.equal(ui.get(changed.controls[0]).role, 'region')
  await page.evaluate(() => document.getElementById('panel').remove())
  await ui.sync()
  assert.deepEqual(ui.get(trigger.id).controls, [])
  await assertConverged(ui)
})

test('form events update values, labels and mutually exclusive controls', async t => {
  const { page, ui } = await fixture(t, `
    <label for="q">City</label><input id="q">
    <input type="password" value="sensitive">
    <input type="radio" name="kind" aria-label="A" checked>
    <input type="radio" name="kind" aria-label="B">
    <button disabled>Reserve</button>`)
  assert.doesNotMatch(JSON.stringify(ui.query()), /sensitive/)
  await ui.fill(ui.one({ name: 'City' }), 'Paris')
  assert.equal(ui.one({ name: 'City' }).value, 'Paris')
  await ui.click(ui.one({ name: 'B' }))
  assert.equal(ui.one({ role: 'radio', checked: true }).name, 'B')
  await assert.rejects(ui.click(ui.one({ disabled: true })), /disabled/)
  await page.evaluate(() => { document.querySelector('label').textContent = 'Destination' })
  await ui.sync()
  assert.equal(ui.one({ name: 'Destination' }).value, 'Paris')
  await assertConverged(ui)
})

test('waits across unrelated events and times out when a predicate stays false', async t => {
  const { page, ui } = await fixture(t, '<output>Loading</output>')
  const done = ui.waitFor(g => g.query({ role: 'status' }).find(n => n.text === 'Done'))
  await page.evaluate(() => {
    const status = document.querySelector('output')
    status.textContent = 'Waiting'
    setTimeout(() => { status.textContent = 'Done' }, 30)
  })
  assert.equal((await done).text, 'Done')
  await assert.rejects(ui.waitFor(() => false, 25), /timed out/)
})

test('refuses stale, renamed, and foreign targets even before the next sync', async t => {
  const { page, ui } = await fixture(t, '<button onclick="window.hit=true">Save</button>')
  const original = ui.one({ name: 'Save' })
  const other = await attach(page)
  await assert.rejects(other.click(original), /foreign/)
  await page.evaluate(() => { document.querySelector('button').textContent = 'Delete' })
  await assert.rejects(ui.click(original), /Stale/)
  await page.evaluate(() => {
    const button = document.querySelector('button')
    button.textContent = 'Save'
    button.replaceWith(button.cloneNode(true))
  })
  await assert.rejects(ui.click(original), /Stale/)
  const delta = await ui.sync()
  assert.deepEqual(delta.removed, [original.id])
  assert.notEqual(delta.added[0].id, original.id)
  assert.equal(await page.evaluate(() => window.hit), undefined)
  await assertConverged(ui)
})

test('supports explicit rescan and closing twice', async t => {
  const { page, ui } = await fixture(t, '<input aria-label="Name">')
  await page.evaluate(() => { document.querySelector('input').value = 'Ada' })
  await ui.sync({ full: true })
  assert.equal(ui.one({ role: 'textbox' }).value, 'Ada')
  await ui.close()
  await ui.close()
  await assert.rejects(ui.sync(), /closed/)
  assert.throws(() => ui.query(), /closed/)
})

test('cleanup after navigation allows a new independent graph', async t => {
  const { page, ui } = await fixture(t, '<button>Old</button>')
  const old = ui.one({ name: 'Old' })
  await page.goto('data:text/html,<button>New</button>')
  await ui.close()
  const next = await attach(page)
  assert.equal(next.one({ role: 'button' }).name, 'New')
  await assert.rejects(next.click(old), /foreign/)
})

test('link navigation replaces the graph without replaying the click or reusing IDs', async t => {
  const { page, ui } = await fixture(t, '<a href="https://axloop.test/two">Next</a>')
  let visits = 0
  await page.route('https://axloop.test/two', route => {
    visits++
    return route.fulfill({ contentType: 'text/html', body: '<button>Finish</button>' })
  })
  const link = ui.one({ role: 'link' })
  const delta = await ui.click(link)
  assert.equal(visits, 1)
  assert.deepEqual(delta.removed, [link.id])
  assert.equal(ui.get(link.id), undefined)
  assert.equal(ui.one({ role: 'button' }).name, 'Finish')
  await assert.rejects(ui.click(link), /Stale/)
})
