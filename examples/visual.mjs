// A reproducible visual walkthrough. No screenshots of the source page, no model calls.
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { attachVisual } from '@gio99c/axloop/visual'

const out = '.benchmarks/visual-demo'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: process.env.AXLOOP_CHANNEL })
try {
  const page = await browser.newPage({ viewport: { width: 720, height: 438 } })
  await page.setContent(`<!doctype html>
    <style>
      * { box-sizing:border-box }
      body { margin:0; color:#163431; background:#eef1ec; font:16px Arial,sans-serif }
      main { margin:23px auto; width:674px; height:392px; border-radius:20px; overflow:hidden;
             display:grid; grid-template-columns:254px 1fr; background:white;
             box-shadow:0 6px 16px #1634310b }
      aside { padding:34px 26px; background:#173d36; color:#fafbf4 }
      small { text-transform:uppercase; font: bold 11px Arial; letter-spacing:2px; color:#bcd3c6 }
      h1 { font:38px/1.1 Georgia,serif; margin:34px 0 16px; letter-spacing:-1px }
      p { font-size:14px; line-height:22px; color:#cfdfd8 }
      #selection { margin-top:60px; padding-top:20px; border-top:1px solid #47635e }
      output { margin-top:9px; display:block; font-size:18px }
      section { padding:28px 32px }
      h2 { font-size:21px; margin:0 0 16px }
      #calendar { display:grid; grid-template-columns:repeat(7, 1fr); gap:5px 4px; place-items:center }
      b { color:#71807d; font-size:12px; line-height:26px }
      button { font:16px Arial; width:42px; height:42px; background:white; color:inherit;
               border:0; border-radius:50%; cursor:pointer }
      button[aria-pressed=true] { background:#f6cb68; color:#1e3633; font-weight:bold }
    </style>
    <main>
      <aside><small>New appointment</small><h1>Choose<br>a date</h1>
        <p>Pick a day to see available<br>appointment times.</p>
        <div id="selection"><small>Selected day</small><output>None</output></div>
      </aside>
      <section><h2>December 2026</h2><div id="calendar">
        ${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day => '<b>'+day+'</b>').join('')}
        <span></span>${Array.from({ length: 31 }, (_, i) => '<button>' + (i + 1) + '</button>').join('')}
      </div></section>
    </main>
    <script>
      for (const button of document.querySelectorAll('button')) {
        button.onclick = () => {
          document.querySelector('button[aria-pressed]')?.removeAttribute('aria-pressed')
          button.setAttribute('aria-pressed', 'true')
          document.querySelector('output').textContent = button.textContent + ' December 2026'
        }
      }
    </script>`)
  const view = await attachVisual(page)
  const first = await view.observe()
  await writeFile(out + '/initial.png', first.png)
  const composed = PNG.sync.read(first.png)
  // Absolute CSS coordinates from the reconstructed viewport.
  await page.mouse.click(487, 236)
  const next = await view.observe()
  if (next.kind !== 'patch') throw new Error('Expected a local change')
  const { x, y, width, height } = next.rect
  await writeFile(out + '/patch.png', next.png)
  PNG.bitblt(PNG.sync.read(next.png), composed, 0, 0, width, height, x, y)
  await writeFile(out + '/composed.png', PNG.sync.write(composed))
  const check = await view.observe({ full: true })
  if (!PNG.sync.read(check.png).data.equals(composed.data)) throw new Error('Patch mismatch')
  console.log('Selected', await page.locator('output').textContent())
  console.log('Captured', next.captured)
  console.log('Patch', next.rect, '·', next.events, 'events ·', next.snapshots, 'new DOM snapshots')
  console.log('Initial image, patch and recomposed image written to', out)
  await view.close()
} finally {
  await browser.close()
}
