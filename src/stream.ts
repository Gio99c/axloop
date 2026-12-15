import { planCapture, type CapturePlan } from './regions.js'
import { record } from '@rrweb/record'
import { Replayer } from '@rrweb/replay'
import { EventType, type eventWithTime } from '@rrweb/types'

// Run only in the source document. The event queue never leaves the two browser
// contexts and their driver. Treat it as sensitive, just like the live DOM.
export function capture() {
  const events: eventWithTime[] = []
  const stop = record({
    emit: event => events.push(event),
    inlineStylesheet: true,
    inlineImages: true,
    recordCanvas: false,
    sampling: { mousemove: false, scroll: 0 },
    recordAfter: 'DOMContentLoaded',
  })
  if (!stop) throw new Error('Could not start rrweb')
  return {
    drain() {
      const batch = events.splice(0)
      return { events: batch, snapshots: batch.filter(e => e.type === EventType.FullSnapshot).length }
    },
    stop,
  }
}

// Run in a separate offline context. Only the replayer sees the recorded DOM.
// No application scripts, session cookies or browsing permissions are needed.
export function renderer() {
  const style = document.createElement('style')
  style.textContent = 'html,body{margin:0;overflow:hidden}iframe{border:0;display:block}.replayer-mouse{display:none}'
  document.head.append(style)
  const player = new Replayer([], {
    liveMode: true, useVirtualDom: false, mouseTail: false, pauseAnimation: true,
    root: document.body, triggerFocus: true,
  })
  player.startLive()
  let watched: Document | undefined
  let invalid = true
  const invalidate = (event: Event) => {
    // Inline style blocks can emit a delayed load after their rules were applied.
    if (event.type === 'load' && (event.target as Element)?.nodeName === 'STYLE') return
    invalid = true
  }
  return async (batch: eventWithTime[], refresh = false): Promise<CapturePlan> => {
    const current = player.iframe.contentDocument
    const finish = refresh || invalid || !current?.body || current !== watched
      ? () => ({ kind: 'full' } as const)
      : planCapture(current, batch, id => player.getMirror().getNode(id))
    if (!batch.length && !invalid && !refresh && current === watched && current?.body) return finish()
    // Events can arrive in a burst long after capture. Apply them in capture order
    // up to the current decision, without playing back the model's thinking time.
    const time = Date.now() - 1
    for (const event of batch) player.addEvent({ ...event, timestamp: time })
    const doc = player.iframe.contentDocument
    if (!doc?.body || player.iframe.style.display === 'none') throw new Error('Incomplete replay')
    if (doc !== watched) {
      watched = doc
      doc.addEventListener('load', invalidate, true)
      doc.addEventListener('scroll', invalidate, true)
      doc.fonts.addEventListener('loadingdone', invalidate)
    }
    await doc.fonts.ready
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    const result = invalid || current !== doc ? { kind: 'full' } as const : finish()
    invalid = false
    return result
  }
}
