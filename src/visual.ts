import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import type { Page, JSHandle } from 'playwright'
import type { CapturePlan, Clip } from './regions.js'
import type { capture } from './stream.js'

const bundle = readFileSync(new URL('./stream.js', import.meta.url), 'utf8')
type Bitmap = ReturnType<typeof PNG.sync.read>

export interface VisualUpdate {
  /** Apply in sequence. A full update replaces all earlier updates. */
  sequence: number
  viewport: { width: number, height: number }
  /** Actual screenshot region, before trimming. Null for a skipped capture. */
  captured: Clip | null
  events: number
  snapshots: number
  kind: 'full' | 'patch' | 'unchanged'
  /** Absolute CSS pixel coordinates, matching Playwright's mouse API. */
  rect: { x: number, y: number, width: number, height: number } | null
  png: Buffer | null
}

type ImageUpdate = Pick<VisualUpdate, 'kind' | 'rect' | 'png'>

function patch(previous: Bitmap, image: Bitmap, clip: Clip): ImageUpdate {
  // Compare only the captured rectangle. The cache keeps absolute CSS coordinates.
  const { width, height } = image
  let left = width, top = height, right = 0, bottom = 0
  for (let y = 0; y < height; y++) {
    const start = ((clip.y + y) * previous.width + clip.x) * 4
    const row = image.data.subarray(y * width * 4, (y + 1) * width * 4)
    if (row.equals(previous.data.subarray(start, start + row.length))) continue
    for (let x = 0; x < width; x++) {
      if (previous.data.readUInt32LE(start + x * 4) === row.readUInt32LE(x * 4)) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x + 1)
      bottom = y + 1
    }
  }
  if (!bottom) return { kind: 'unchanged', rect: null, png: null }
  left = Math.max(0, left - 16)
  top = Math.max(0, top - 16)
  const w = Math.min(width, right + 16) - left
  const h = Math.min(height, bottom + 16) - top
  const crop = new PNG({ width: w, height: h })
  PNG.bitblt(image, crop, left, top, w, h, 0, 0)
  const rect = { x: clip.x + left, y: clip.y + top, width: w, height: h }
  PNG.bitblt(crop, previous, 0, 0, w, h, rect.x, rect.y)
  return { kind: 'patch', rect, png: PNG.sync.write(crop) }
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
    ) as JSHandle<{ apply(events: unknown[], refresh: boolean): Promise<CapturePlan> }>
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
          const plan = await replay.evaluate((r, args) => r.apply(args.events, args.refresh),
            { events: batch.events as unknown[], refresh: full || !previous || sequence % 5 === 0 })
          const captured = plan.kind === 'idle' ? null :
            plan.kind === 'clip' ? plan.clip : { x: 0, y: 0, ...viewport }
          let update: ImageUpdate = { kind: 'unchanged', rect: null, png: null }
          if (captured) {
            const png = await mirror.screenshot({ scale: 'css', clip: captured })
            const image = PNG.sync.read(png)
            if (image.width !== captured.width || image.height !== captured.height) {
              throw new Error('Replay capture dimensions changed')
            }
            if (plan.kind === 'clip' && previous) {
              update = patch(previous, image, captured)
            } else {
              previous = image
              update = { kind: 'full', rect: captured, png }
            }
          }
          return { ...update, captured, sequence: ++sequence, viewport: { ...viewport },
            events: batch.events.length, snapshots: batch.snapshots }
        })
        // A failed screenshot may have consumed the batch. Refresh on recovery.
        pending = read.catch(() => { previous = undefined })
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
