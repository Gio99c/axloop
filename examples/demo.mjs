import { chromium } from 'playwright'
import { attach } from '@gio99c/axloop'

const browser = await chromium.launch({ channel: process.env.AXLOOP_CHANNEL })
try {
  const page = await browser.newPage()
  // A local, deterministic store. One price changes after a simulated server response.
  await page.setContent(`
    <button onclick="setTimeout(() => price.textContent = '€48', 100)">Refresh prices</button>
    <ul>
      <li><h2>Slate</h2><p>€68</p><button>Choose</button></li>
      <li><h2>Ink</h2><p id="price">€80</p><button>Choose</button></li>
    </ul>
    <output>Nothing selected</output>
    <script>
      for (const row of document.querySelectorAll('li')) {
        row.querySelector('button').onclick = () => {
          document.querySelector('output').textContent = 'Selected ' + row.querySelector('h2').textContent
        }
      }
    </script>
  `)

  const ui = await attach(page)
  console.log('Watching', ui.query({ role: 'listitem' }).length, 'products')
  await ui.click(ui.one({ role: 'button', name: 'Refresh prices' }))
  const deal = await ui.waitFor(graph =>
    graph.query({ role: 'listitem' }).find(row => {
      const price = graph.one({ within: row, role: 'paragraph' }).text
      return Number(price.slice(1)) < 50
    })
  )
  console.log('Under €50:', deal.text)
  const changes = await ui.click(ui.one({ within: deal, name: 'Choose' }))
  console.log('Graph update:', changes.updated.map(n => [n.id, n.role, n.text]))
  if (ui.one({ role: 'status' }).text !== 'Selected Ink') throw Error('Wrong selection')
  await ui.close()
} finally {
  await browser.close()
}
