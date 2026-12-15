import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'
import { attach } from '@gio99c/axloop'

const size = 300
const rounds = 40
const browser = await chromium.launch({ channel: process.env.AXLOOP_CHANNEL })
const page = await browser.newPage()
const html = Array.from({ length: size }, (_, i) => '<button>Row ' + i + '</button>').join('')
const modes = ['Playwright in page', 'Playwright text list', 'AXLoop', 'AXLoop full rescan']
const rows = new Map(modes.map(mode => [mode, { setup: [], reads: [], totals: [], visited: [] }]))
const now = () => performance.now()
function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const half = Math.floor(values.length / 2)
  return (sorted[half] + sorted[sorted.length - 1 - half]) / 2
}

async function run(mode, count, record) {
  await page.setContent(html)
  const row = rows.get(mode)
  const start = now()
  const ui = mode.startsWith('AXLoop') ? await attach(page) : null
  const buttons = page.locator('button')
  const setup = now() - start
  if (record) row.setup.push(setup)
  let previous = null
  for (let i = 0; i < count; i++) {
    const next = (i * 43) % size
    await page.evaluate(({ previous, next }) => {
      const buttons = document.querySelectorAll('button')
      if (previous !== null) buttons[previous].textContent = 'Row ' + previous
      buttons[next].textContent = 'Selected ' + next
    }, { previous, next })
    previous = next

    const begin = now()
    let found, visited
    if (ui) {
      const delta = await ui.sync({ full: mode === 'AXLoop full rescan' })
      visited = delta.visited
      found = ui.one({ role: 'button', name: /^Selected / }).name
    } else if (mode === 'Playwright text list') {
      found = (await buttons.allTextContents()).find(text => text.startsWith('Selected '))
    } else {
      found = await page.evaluate(() => {
        for (const button of document.querySelectorAll('button')) {
          if (button.textContent.startsWith('Selected ')) return button.textContent
        }
      })
    }
    const elapsed = now() - begin
    assert.equal(found, 'Selected ' + next)
    if (mode === 'AXLoop') assert.ok(visited <= 4, 'Local update scanned unrelated controls')
    if (record) {
      row.reads.push(elapsed)
      if (ui) row.visited.push(visited)
    }
  }
  if (record) row.totals.push(now() - start)
  await ui?.close()
}

try {
  console.log('Chromium', browser.version(), '·', size, 'buttons · two passes of', rounds, 'edits')
  for (const mode of modes) await run(mode, 3, false)
  for (const mode of [...modes, ...modes.toReversed()]) await run(mode, rounds, true)
  const report = {}
  for (const [mode, row] of rows) {
    report[mode] = {
      'setup ms': median(row.setup).toFixed(2),
      'read p50 ms': median(row.reads).toFixed(2),
      'pass incl. edits ms': median(row.totals).toFixed(2),
      'AXLoop elements visited p50': row.visited.length ? median(row.visited) : '—'
    }
  }
  console.table(report)
} finally {
  await browser.close()
}
