import { EventType, IncrementalSource, MouseInteractions, type eventWithTime } from '@rrweb/types'

export type Clip = { x: number, y: number, width: number, height: number }
export type CapturePlan = { kind: 'full' | 'idle' } | { kind: 'clip', clip: Clip }

const full = { kind: 'full' } as const
const idle = { kind: 'idle' } as const

// rrweb IDs are stable across a batch. Read old boxes before replay can delete
// them. Include reflowed siblings even if no mutation targeted them directly.
function layout(doc: Document) {
  const boxes = new Map<Element, DOMRect>()
  for (const element of doc.body.querySelectorAll('*')) {
    if (element.shadowRoot || boxes.size >= 2000) return null
    boxes.set(element, element.getBoundingClientRect())
  }
  return boxes
}

function globalStyles(doc: Document) {
  // A sibling combinator or parent state selector can repaint a distant node
  // without moving it. Inaccessible stylesheets are equally ambiguous.
  function risky(rules: CSSRuleList): boolean {
    for (const rule of rules) {
      if ('selectorText' in rule && typeof rule.selectorText === 'string') {
        const selector = rule.selectorText
        if (/:has\(|:focus-within|[+~](?!=)/.test(selector) &&
            (selector.includes('::') || doc.querySelector(selector))) return true
      }
      if ('cssRules' in rule && risky(rule.cssRules as CSSRuleList)) return true
    }
    return false
  }
  try {
    for (const sheet of doc.styleSheets) if (risky(sheet.cssRules)) return true
  } catch { return true }
  return false
}

export function planCapture(doc: Document, batch: eventWithTime[], lookup: (id: number) => Node | null) {
  const ids = new Set<number>()
  const inserted = new Set<number>()
  const writes = new Map<number, Map<string, unknown>>()
  let structural = false
  for (const event of batch) {
    if (event.type !== EventType.IncrementalSnapshot) return () => full
    const data = event.data
    switch (data.source) {
      case IncrementalSource.Mutation:
        if (data.isAttachIframe) return () => full
        if (data.adds.length || data.removes.length || data.texts.length) structural = true
        for (const item of data.texts) ids.add(item.id)
        for (const { id, attributes } of data.attributes) {
          const values = writes.get(id) ?? new Map<string, unknown>()
          for (const [name, value] of Object.entries(attributes)) values.set(name, value)
          writes.set(id, values)
        }
        for (const item of data.adds) {
          if ('tagName' in item.node && ['style', 'link'].includes(item.node.tagName)) return () => full
          inserted.add(item.node.id)
        }
        for (const item of [...data.removes, ...data.adds]) ids.add(item.parentId)
        break
      case IncrementalSource.ViewportResize:
        if (data.width !== doc.defaultView!.innerWidth || data.height !== doc.defaultView!.innerHeight) {
          return () => full
        }
        break
      case IncrementalSource.MouseInteraction:
        // At fractional device scale Chromium can rasterize a native button
        // differently after a focus change, even inside the requested clip.
        if ((data.type === MouseInteractions.Focus || data.type === MouseInteractions.Blur) &&
            !Number.isInteger(doc.defaultView!.devicePixelRatio)) return () => full
        ids.add(data.id)
        break
      case IncrementalSource.Input:
        ids.add(data.id)
        break
      default:
        // Includes scrolling, selection, stylesheets, viewport and font changes.
        return () => full
    }
  }
  // Observers can decorate the entire page and undo their writes between reads.
  // Replay every event, but invalidate only attributes with a net change.
  for (const [id, values] of writes) {
    const node = lookup(id)
    if (!node || node.nodeType !== 1) return () => full
    for (const [name, value] of values) {
      if ((node as Element).getAttribute(name) !== value) {
        ids.add(id)
        structural = true
        break
      }
    }
  }
  // The existing ancestor covers all nested additions, including text nodes.
  for (const id of inserted) ids.delete(id)
  if (!ids.size) return () => idle
  if (globalStyles(doc)) return () => full
  const before = structural ? layout(doc) : undefined
  if (before === null) return () => full
  const w = doc.defaultView!.innerWidth, h = doc.defaultView!.innerHeight
  const top = doc.defaultView!.scrollY, left = doc.defaultView!.scrollX
  let x = w, y = h, right = 0, bottom = 0
  function include(box: DOMRect) {
    if (!box.width || !box.height) return
    x = Math.min(x, Math.floor(box.left) - 32)
    y = Math.min(y, Math.floor(box.top) - 32)
    right = Math.max(right, Math.ceil(box.right) + 32)
    bottom = Math.max(bottom, Math.ceil(box.bottom) + 32)
  }
  function targets() {
    for (const id of ids) {
      const node = lookup(id)
      const el = node?.nodeType === 1 ? node as Element : node?.parentElement
      if (!el || el.ownerDocument !== doc || !doc.body.contains(el) || el === doc.body ||
          el.matches('style,link,iframe,select,option,input[type=radio]') || el.shadowRoot) return false
      include(el.getBoundingClientRect())
      for (const child of el.querySelectorAll('*')) include(child.getBoundingClientRect())
    }
    return true
  }
  if (!targets()) return () => full
  return (): CapturePlan => {
    if (globalStyles(doc)) return full
    if (doc.defaultView!.scrollY !== top || doc.defaultView!.scrollX !== left || !targets()) return full
    if (before) {
      const after = layout(doc)
      if (!after) return full
      for (const [el, old] of before) {
        const now = after.get(el)
        if (!now || old.x !== now.x || old.y !== now.y || old.width !== now.width || old.height !== now.height) {
          include(old)
          if (now) include(now)
        }
      }
      for (const [el, box] of after) if (!before.has(el)) include(box)
    }
    x = Math.max(0, x)
    y = Math.max(0, y)
    const width = Math.min(w, right) - x, height = Math.min(h, bottom) - y
    if (width <= 0 || height <= 0) return idle
    if (width * height >= 0.7 * w * h) return full
    return { kind: 'clip', clip: { x, y, width, height } }
  }
}
