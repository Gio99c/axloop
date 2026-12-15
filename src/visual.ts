import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import type { Page, JSHandle } from 'playwright'
import type { capture } from './stream.js'

const bundle = readFileSync(new URL('./stream.js', import.meta.url), 'utf8')
type Bitmap = ReturnType<typeof PNG.sync.read>

export interface VisualUpdate {
  /** Apply in sequence. A full update replaces all earlier updates. */
  sequence: number
  viewport: { width: number, height: number }
  events: number
  snapshots: number
  kind: 'full' | 'patch' | 'unchanged'
  /** Absolute CSS pixel coordinates, matching Playwright's mouse API. */
  rect: { x: number, y: number, width: number, height: number } | null
  png: Buffer | null
}

type ImageUpdate = Pick<VisualUpdate, 'kind' | 'rect' | 'png'>

function difference(previous: Bitmap | undefined, image: Bitmap, png: Buffer): ImageUpdate {
  const { width, height } = image
  const full: ImageUpdate = { kind: 'full', rect: { x: 0, y: 0, width, height }, png }
  if (!previous || previous.width !== width || previous.height !== height) return full
  if (previous.data.equals(image.data)) return { kind: 'unchanged', rect: null, png: null }

  let left = width, top = height, right = 0, bottom = 0
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (previous.data.readUInt32LE(i) === image.data.readUInt32LE(i)) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x + 1)
      bottom = y + 1
    }
  }
  // Match the benchmark's 16px context margin and 70% full-frame threshold.
  left = Math.max(0, left - 16)
  top = Math.max(0, top - 16)
  const w = Math.min(width, right + 16) - left
  const h = Math.min(height, bottom + 16) - top
  if (w * h >= width * height * 0.7) return full
  const crop = new PNG({ width: w, height: h })
  for (let row = 0; row < h; row++) {
    const start = ((row + top) * width + left) * 4
    image.data.copy(crop.data, row * w * 4, start, start + w * 4)
  }
  return { kind: 'patch', rect: { x: left, y: top, width: w, height: h }, png: PNG.sync.write(crop) }
}

export interface VisualSession {
  observe(options?: { full?: boolean }): Promise<VisualUpdate>
  close(): Promise<void>
}

/** Attach to one loaded document. Send actions to the original Playwright page.
 * The mirror is offline and scripts inside the recorded page cannot run there.
 */
export async function attachVisual(source: Page): Promise<VisualSession> {
  const viewport = source.viewportSize()
  const browser = source.context().browser()
  if (!browser || !viewport) throw new Error('Expected a browser with a fixed viewport')
  await source.waitForLoadState('domcontentloaded')
  const context = await browser.newContext({ viewport, offline: true, serviceWorkers: 'block' })
  try {
    await context.route('**/*', route => route.abort())
    const mirror = await context.newPage()
    const replay = await mirror.evaluateHandle(
      '(() => {\n' + bundle + '\nreturn {apply: AXLoopStream.renderer()} })()'
    ) as JSHandle<{ apply(events: unknown[]): Promise<void> }>
    const recorder = await source.evaluateHandle(
      '(() => {\n' + bundle + '\nreturn AXLoopStream.capture() })()'
    ) as JSHandle<ReturnType<typeof capture>>

    let previous: Bitmap | undefined
    let sequence = 0
    let closed = false
    let pending: Promise<unknown> = Promise.resolve()

    return {
      observe({ full = false } = {}) {
        const read = pending.then(async () => {
          if (closed) throw new Error('Visual session closed')
          const size = source.viewportSize()
          if (size?.width !== viewport.width || size.height !== viewport.height) {
            throw new Error('Viewport changed. Close and reattach the visual session.')
          }
          const batch = await recorder.evaluate(o => o.drain())
          await replay.evaluate((r, events) => r.apply(events), batch.events as unknown[])
          const png = await mirror.screenshot({ scale: 'css' })
          const image = PNG.sync.read(png)
          const update = difference(full || sequence % 5 === 0 ? undefined : previous, image, png)
          previous = image
          return { ...update, sequence: ++sequence, viewport: { ...viewport },
            events: batch.events.length, snapshots: batch.snapshots }
        })
        pending = read.catch(() => {})
        return read
      },
      async close() {
        if (closed) return
        closed = true
        await pending
        try {
          if (!source.isClosed()) await recorder.evaluate(o => o.stop())
        } catch (error) {
          if (!/context was destroyed|has been closed|Cannot find context/i.test(String(error))) throw error
        } finally {
          previous = undefined
          await recorder.dispose()
          await context.close()
        }
      },
    }
  } catch (error) {
    await context.close()
    throw error
  }
}
